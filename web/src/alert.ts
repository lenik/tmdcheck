export function showAlert(message: string, title?: string): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    window.alert(message);
    return;
  }
  const titleEl = modal.querySelector<HTMLElement>("#alert-title");
  const bodyEl = modal.querySelector<HTMLElement>("#alert-body");
  if (titleEl) {
    titleEl.textContent = title || "tmdcheck";
  }
  if (bodyEl) {
    bodyEl.textContent = message;
  }
  modal.hidden = false;
  modal.querySelector<HTMLButtonElement>("#alert-ok")?.focus();
}

export function closeAlert(): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (modal) {
    modal.hidden = true;
  }
}

export function wireAlert(): void {
  const modal = document.querySelector<HTMLDivElement>("#alert-modal");
  if (!modal) {
    return;
  }
  modal.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    if (target === modal || target.id === "alert-ok") {
      closeAlert();
    }
  });
}
