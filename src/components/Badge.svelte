<script lang="ts">
  export let value: any;
</script>

<span class="badge">{value}</span>

<style>
  .badge {
    display: inline-block;
    padding: 0 0.25rem;
    color: var(--lg-label-2, #8e8e93);
    background: transparent;
    font-size: 0.94rem;
    font-weight: 400;
    line-height: 1.5;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
</style>
