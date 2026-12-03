<script lang="ts">
  // Кружок выбора в стиле iOS: пустой контур или заливка акцентом с белой галочкой.
  export let checked = false;
</script>

<span
  class="select-check"
  class:checked
  role="img"
  aria-label={checked ? "Выбрано" : "Не выбрано"}
>
  {#if checked}
    <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24">
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      <path
        d="M7.2 12.4l3.1 3.1 6.5-7"
        fill="none"
        stroke="#fff"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  {/if}
</span>

<style>
  .select-check {
    flex: 0 0 24px;
    width: 24px;
    height: 24px;
    margin-right: 12px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1.5px var(--lg-label-3);
    color: var(--lg-accent);
    display: inline-flex;
    animation: check-in 0.18s ease-out;
  }

  .select-check.checked {
    box-shadow: none;
  }

  svg {
    display: block;
  }

  @keyframes check-in {
    from {
      opacity: 0;
      transform: scale(0.6);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .select-check {
      animation: none;
    }
  }
</style>
