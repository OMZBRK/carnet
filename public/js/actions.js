// Registre des actions déclenchées par les attributs data-action / data-change / data-input / data-enter.
export const handlers = Object.create(null);

export function on(map) {
  for (const [name, fn] of Object.entries(map)) {
    if (handlers[name]) console.warn(`Action déjà définie : ${name}`);
    handlers[name] = fn;
  }
}
