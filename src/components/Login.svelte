<script lang="ts">
  import { apiConfig, group, isAuthenticated } from "../state/stores";
  import { AuthenticationApi } from "../client/apis";
  import { setGroup } from "../util/auth";
  import { Configuration } from "../client";
  import { StorageKeys } from "../types/enums";
  import { getContext } from "svelte";

  let totpCode = "";
  let playbackGroup: string = localStorage.getItem(StorageKeys.GROUP);
  let loginError = false;
  let isLoggingIn = false;
  const cache = getContext("cache");

  async function login() {
    console.debug("Initiating client login");
    loginError = false;
    if (!/^\d{6}$/.test(totpCode) || isLoggingIn) return;

    isLoggingIn = true;
    const client = new AuthenticationApi($apiConfig);
    try {
      await client.authenticatePost({ secret: totpCode });
      console.debug("Client successfully authenticated with server");
      $isAuthenticated = true;
      apiConfig.update(
        (cfg) =>
          new Configuration({
            basePath: cfg.basePath,
            credentials: cfg.credentials,
          })
      );
      setGroup(playbackGroup);
    } catch (e) {
      console.error("Login error", e);
      loginError = true;
      $isAuthenticated = false;
    } finally {
      totpCode = "";
      isLoggingIn = false;
    }
  }
</script>

<div class="login">
  <h1>Вход в Volna</h1>
  {#if cache == null}
    <p class="warning" role="alert">
      Service Worker недоступен. Проверьте HTTPS-соединение и сертификат.
      Без него офлайн-кэш и часть функций работать не будут.
    </p>
  {/if}
  {#if loginError}
    <p class="warning" role="alert">
      Неверный или просроченный код. При частых ошибках подождите пять минут.
    </p>
  {/if}
  <form on:submit|preventDefault={login}>
    <label for="totp-code">Код Google Authenticator</label>
    <input
      type="text"
      name="totp-code"
      id="totp-code"
      inputmode="numeric"
      pattern={"[0-9]{6}"}
      maxlength="6"
      autocomplete="one-time-code"
      placeholder="000000"
      required
      disabled={isLoggingIn}
      bind:value={totpCode}
    />
    <label for="playback-group">Playback Group</label>
    <input
      type="text"
      name="playback-group"
      id="playback-group"
      bind:value={playbackGroup}
    />
    <button id="login-button" disabled={isLoggingIn}>
      {isLoggingIn ? "Проверка…" : "Войти"}
    </button>
  </form>
</div>
