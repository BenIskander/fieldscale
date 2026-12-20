export async function askText(label: string, initial = "") {
  if (!window.fieldscale) return prompt(label, initial);
  const panel = document.createElement("dialog"),
    form = document.createElement("form");
  form.method = "dialog";
  form.className = "issueForm";
  const field = document.createElement("label"),
    input = document.createElement("input");
  field.textContent = label;
  input.value = initial;
  field.append(input);
  const submit = document.createElement("button");
  submit.value = "accept";
  submit.textContent = "Continue";
  const cancel = document.createElement("button");
  cancel.value = "cancel";
  cancel.textContent = "Cancel";
  form.append(field, submit, cancel);
  panel.append(form);
  document.body.append(panel);
  panel.showModal();
  input.select();
  await new Promise((resolve) => (panel.onclose = resolve));
  panel.remove();
  return panel.returnValue === "accept" ? input.value : null;
}
