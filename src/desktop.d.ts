type InputDocument = { name: string; data: Uint8Array };
interface Window {
  fieldscale?: {
    workbook(payload:string):Promise<Uint8Array>;
    open(): Promise<InputDocument | null>;
    initial(): Promise<InputDocument | null>;
    save(name: string, data: Uint8Array): Promise<string | null>;
    onProject(callback: () => void): void;
  };
}
