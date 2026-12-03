<script lang="ts">
  // Подтверждение в стиле iOS UIAlertController: карточка по центру, стекло, две кнопки.
  import { createEventDispatcher, onMount, tick } from "svelte";
  import { cubicOut } from "svelte/easing";

  export let title: string;
  export let message: string;
  export let busy = false;
  export let confirmLabel = "Удалить";
  export let cancelLabel = "Отмена";

  const dispatch = createEventDispatcher<{ cancel: void; confirm: void }>();
  let cancelButton: HTMLButtonElement;
  const titleId = `alert-title-${Math.random().toString(36).slice(2, 8)}`;

  function reducedMotion() {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  }

  // Появление как у UIAlertController: scale 1.1 → 1 + fade; при reduced motion — только fade.
  function alertIn(_node: Element, { duration = 200 } = {}) {
    const scale = !reducedMotion();
    return {
      duration,
      easing: cubicOut,
      css: (t: number) =>
        `opacity:${t};` + (scale ? `transform:scale(${1.1 - 0.1 * t});` : ""),
    };
  }

  function fadeOnly(_node: Element, { duration = 200 } = {}) {
    return { duration, css: (t: number) => `opacity:${t}` };
  }

  function portal(node: HTMLElement) {
    document.body.appendChild(node);
    return { destroy: () => node.remove() };
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Escape" && !busy) {
      e.preventDefault();
      e.stopPropagation();
      dispatch("cancel");
    } else if (e.key === "Tab") {
      // Фокус не уходит из алерта
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>(".ios-alert button:not([disabled])")
      );
      if (buttons.length === 0) return;
      const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.shiftKey
        ? buttons[(idx - 1 + buttons.length) % buttons.length]
        : buttons[(idx + 1) % buttons.length];
      e.preventDefault();
      next.focus();
    }
  }

  onMount(async () => {
    await tick();
    // Безопасное действие по умолчанию
    cancelButton?.focus({ preventScroll: true });
  });
</script>

<svelte:window on:keydown|capture={onKeydown} />

<div class="alert-layer" use:portal>
  <div class="alert-dim" transition:fadeOnly|global={{ duration: 200 }}></div>
  <div
    class="ios-alert"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby={titleId}
    in:alertIn|global
    out:fadeOnly|global={{ duration: 150 }}
  >
    <div class="alert-content">
      <h2 id={titleId}>{title}</h2>
      <p>{message}</p>
    </div>
    <div class="alert-actions">
      <button
        type="button"
        bind:this={cancelButton}
        disabled={busy}
        on:click={() => dispatch("cancel")}>{cancelLabel}</button
      >
      <button
        type="button"
        class="destructive"
        disabled={busy}
        aria-busy={busy}
        on:click={() => dispatch("confirm")}
        >{busy ? "Удаление…" : confirmLabel}</button
      >
    </div>
  </div>
</div>

<style>
  .alert-layer {
    position: fixed;
    inset: 0;
    z-index: 1100;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .alert-dim {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.2);
  }

  :global(:root[data-theme="dark"]) .alert-dim {
    background: rgba(0, 0, 0, 0.48);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme="light"])) .alert-dim {
      background: rgba(0, 0, 0, 0.48);
    }
  }

  .ios-alert {
    position: relative;
    width: 270px;
    max-width: 100%;
    overflow: hidden;
    border-radius: 14px;
    background-color: var(--lg-glass-bg-solid);
    box-shadow:
      0 10px 40px rgba(0, 0, 0, 0.18),
      inset 0 0 0 0.5px var(--lg-glass-hairline);
    color: var(--lg-label);
    font-family: var(--lg-font, inherit);
    text-align: center;
  }

  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .ios-alert {
      /* Алерт плотнее меню: текст должен читаться поверх любого списка */
      background-color: color-mix(in srgb, var(--lg-glass-bg-solid) 78%, transparent);
      -webkit-backdrop-filter: blur(30px) saturate(190%);
      backdrop-filter: blur(30px) saturate(190%);
    }
  }

  .alert-content {
    padding: 19px 16px 18px;
  }

  h2 {
    margin: 0 0 4px;
    font-size: 17px;
    font-weight: 600;
    line-height: 22px;
    letter-spacing: -0.43px;
    color: var(--lg-label);
    overflow-wrap: anywhere;
  }

  p {
    margin: 0;
    font-size: 13px;
    line-height: 18px;
    letter-spacing: -0.08px;
    color: var(--lg-label);
    overflow-wrap: anywhere;
  }

  .alert-actions {
    display: flex;
    border-top: 0.5px solid var(--lg-separator);
  }

  button {
    all: unset;
    box-sizing: border-box;
    flex: 1 1 0;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    margin: 0;
    border: 0;
    /* global.css делает все кнопки капсулами через !important */
    border-radius: 0 !important;
    font-weight: 400 !important;
    box-shadow: none;
    background: transparent;
    padding: 0 8px;
    font-size: 17px;
    line-height: 22px;
    letter-spacing: -0.43px;
    text-align: center;
    color: var(--lg-accent);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }

  button + button {
    border-left: 0.5px solid var(--lg-separator);
  }

  @media (hover: hover) {
    button:hover:not([disabled]) {
      background: var(--lg-fill-3);
    }
  }

  button:active:not([disabled]) {
    background: var(--lg-fill-3);
  }

  button:focus-visible {
    outline: 2px solid var(--lg-accent-ring);
    outline-offset: -2px;
  }

  button[disabled] {
    cursor: default;
    opacity: 0.5;
  }

  .destructive {
    color: var(--lg-destructive);
    font-weight: 600 !important;
  }

  @media (prefers-reduced-transparency: reduce) {
    .ios-alert {
      background-color: var(--lg-glass-bg-solid);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
</style>
