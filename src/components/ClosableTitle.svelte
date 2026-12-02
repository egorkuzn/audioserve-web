<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import SfIcon from "./SfIcon.svelte";

  const dispatch = createEventDispatcher();
  const close = () => dispatch("close");
</script>

<h2>
  <span><slot /></span>
  <button type="button" class="close" on:click={close} aria-label="Закрыть">
    <SfIcon name="xmark" size="1.1rem" />
  </button>
</h2>

<style>
  h2 {
    display: flex;
    align-items: center;
    gap: 1rem;
  }

  .close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 44px;
    width: 44px;
    height: 44px;
    min-height: 44px;
    margin: 0 0 0 auto;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--lg-fill-3, rgba(118, 118, 128, 0.16));
    color: var(--lg-label, inherit);
    box-shadow: none;
  }

  .close:active {
    background: var(--lg-fill-2, rgba(120, 120, 128, 0.24));
  }
</style>
