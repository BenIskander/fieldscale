const databaseName = "fieldscale-recovery";
const databaseVersion = 1;
const checkpointVersion = 1;
const checkpointLimit = 10;

export interface RecoveryCheckpoint {
  id: string;
  project: string;
  label: string;
  time: number;
  named: boolean;
  summary: string;
}

interface StoredCheckpoint extends RecoveryCheckpoint {
  sequence: number;
  version: number;
  source: string;
  json: string;
  checksum: string;
}

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function openDatabase(): Promise<IDBDatabase> {
  const opening = indexedDB.open(databaseName, databaseVersion);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    const checkpoints = db.createObjectStore("checkpoints", {
      keyPath: "sequence",
      autoIncrement: true,
    });
    checkpoints.createIndex("id", "id", { unique: true });
    checkpoints.createIndex("project", "project");
    checkpoints.createIndex("source", "source");
    db.createObjectStore("sources");
    db.createObjectStore("sessions");
  };
  return request(opening);
}

async function transact<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => Promise<T>,
): Promise<T> {
  const transaction = db.transaction(
    stores,
    mode,
    mode === "readwrite" ? { durability: "strict" } : undefined,
  );
  const completed = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Recovery transaction was aborted."));
  });
  void completed.catch(() => undefined);
  try {
    const result = await work(transaction);
    await completed;
    return result;
  } catch (error) {
    try {
      transaction.abort();
    } catch {
      // IndexedDB may already have aborted the transaction.
    }
    await completed.catch(() => undefined);
    throw error;
  }
}

async function hash(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function checksum(checkpoint: Omit<StoredCheckpoint, "sequence" | "checksum">): Promise<string> {
  const { version, id, project, label, time, named, summary, source, json } = checkpoint;
  return hash(
    new TextEncoder().encode(
      JSON.stringify([version, id, project, label, time, named, summary, source, json]),
    ),
  );
}

function hasMetadata(checkpoint: StoredCheckpoint): boolean {
  return (
    typeof checkpoint.id === "string" &&
    typeof checkpoint.project === "string" &&
    typeof checkpoint.label === "string" &&
    Number.isFinite(checkpoint.time) &&
    typeof checkpoint.named === "boolean" &&
    typeof checkpoint.summary === "string"
  );
}

function matchesBytes(stored: unknown, pdf: Uint8Array): boolean {
  return (
    stored instanceof Uint8Array &&
    stored.length === pdf.length &&
    stored.every((byte, index) => byte === pdf[index])
  );
}

async function deleteCheckpoint(transaction: IDBTransaction, checkpoint: StoredCheckpoint): Promise<void> {
  const checkpoints = transaction.objectStore("checkpoints");
  await request(checkpoints.delete(checkpoint.sequence));
  if (
    typeof checkpoint.source === "string" &&
    !(await request(checkpoints.index("source").count(checkpoint.source)))
  ) {
    await request(transaction.objectStore("sources").delete(checkpoint.source));
  }
}

export class Recovery {
  private connection?: Promise<IDBDatabase>;
  private readonly claims = new Map<string, string>();
  private pendingSave: Promise<void> = Promise.resolve();

  private database(): Promise<IDBDatabase> {
    this.connection ??= openDatabase()
      .then((db) => {
        db.onversionchange = () => {
          db.close();
          this.connection = undefined;
        };
        db.onclose = () => {
          this.connection = undefined;
        };
        return db;
      })
      .catch((error: unknown) => {
        this.connection = undefined;
        throw error;
      });
    return this.connection;
  }

  async claim(project: string): Promise<void> {
    const token = crypto.randomUUID();
    const db = await this.database();
    await transact(db, ["sessions"], "readwrite", async (transaction) => {
      await request(transaction.objectStore("sessions").put(token, project));
    });
    this.claims.set(project, token);
  }

  async list(): Promise<RecoveryCheckpoint[]> {
    const db = await this.database();
    return transact(db, ["checkpoints"], "readonly", async (transaction) => {
      const checkpoints: StoredCheckpoint[] = await request(transaction.objectStore("checkpoints").getAll());
      return checkpoints
        .reverse()
        .filter(hasMetadata)
        .map(({ id, project, label, time, named, summary }) => ({
          id,
          project,
          label,
          time,
          named,
          summary,
        }));
    });
  }

  async save(
    project: string,
    label: string,
    summary: string,
    json: string,
    pdf: Uint8Array,
    named = false,
  ): Promise<void> {
    const claim = this.claims.get(project);
    if (!claim) throw new Error("Start an editing session before saving recovery checkpoints.");
    const bytes = new Uint8Array(pdf);
    const saving = this.pendingSave.then(async () => {
      JSON.parse(json);
      const checkpoint = {
        version: checkpointVersion,
        id: crypto.randomUUID(),
        project,
        label,
        time: Date.now(),
        named,
        summary,
        source: await hash(bytes),
        json,
      };
      const verified = { ...checkpoint, checksum: await checksum(checkpoint) };
      const db = await this.database();
      await transact(db, ["sessions", "checkpoints", "sources"], "readwrite", async (transaction) => {
        if ((await request(transaction.objectStore("sessions").get(project))) !== claim) {
          throw new Error("Another editing session has taken over this project's recovery storage.");
        }
        const checkpoints = transaction.objectStore("checkpoints");
        const sources = transaction.objectStore("sources");
        if (!matchesBytes(await request(sources.get(checkpoint.source)), bytes)) {
          await request(sources.put(bytes, checkpoint.source));
        }
        await request(checkpoints.add(verified));
        if (named) return;
        const history: StoredCheckpoint[] = await request(checkpoints.index("project").getAll(project));
        for (const expired of history.filter((entry) => !entry.named).slice(0, -checkpointLimit)) {
          await deleteCheckpoint(transaction, expired);
        }
      });
    });
    this.pendingSave = saving.catch(() => undefined);
    await saving;
  }

  async read(id: string): Promise<{ json: string; pdf: Uint8Array }> {
    const db = await this.database();
    const { checkpoint, pdf } = await transact(
      db,
      ["checkpoints", "sources"],
      "readonly",
      async (transaction) => {
        const checkpoint: StoredCheckpoint | undefined = await request(
          transaction.objectStore("checkpoints").index("id").get(id),
        );
        if (!checkpoint) throw new Error("Recovery checkpoint was not found.");
        if (checkpoint.version !== checkpointVersion)
          throw new Error("Unsupported recovery checkpoint version.");
        if (
          !hasMetadata(checkpoint) ||
          typeof checkpoint.json !== "string" ||
          typeof checkpoint.source !== "string"
        ) {
          throw new Error("Recovery checkpoint metadata is damaged.");
        }
        const pdf: unknown = await request(transaction.objectStore("sources").get(checkpoint.source));
        return { checkpoint, pdf };
      },
    );
    if ((await checksum(checkpoint)) !== checkpoint.checksum)
      throw new Error("Recovery checkpoint checksum failed.");
    if (!(pdf instanceof Uint8Array)) throw new Error("Recovery source PDF is missing or damaged.");
    const bytes = new Uint8Array(pdf);
    if ((await hash(bytes)) !== checkpoint.source) throw new Error("Recovery source PDF fingerprint failed.");
    return { json: checkpoint.json, pdf: bytes };
  }

  async remove(id: string): Promise<void> {
    const db = await this.database();
    await transact(db, ["checkpoints", "sources"], "readwrite", async (transaction) => {
      const checkpoint: StoredCheckpoint | undefined = await request(
        transaction.objectStore("checkpoints").index("id").get(id),
      );
      if (!checkpoint) return;
      if (checkpoint.named !== true) throw new Error("Only named recovery backups can be removed.");
      await deleteCheckpoint(transaction, checkpoint);
    });
  }
}
