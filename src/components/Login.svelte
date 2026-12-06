<script lang="ts">
  import { apiConfig, group, isAuthenticated } from "../state/stores";
  import { setGroup } from "../util/auth";
  import { Configuration } from "../client";
  import { StorageKeys } from "../types/enums";
  import { getContext } from "svelte";

  let username = localStorage.getItem(StorageKeys.USER) || "";
  let totpCode = "";
  let playbackGroup: string = localStorage.getItem(StorageKeys.GROUP);
  let loginError = false;
  let isLoggingIn = false;
  const cache = getContext("cache");

  async function login() {
    console.debug("Initiating client login");
    loginError = false;
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(username) || !/^\d{6}$/.test(totpCode) || isLoggingIn)
      return;

    isLoggingIn = true;
    try {
      const response = await fetch(`${$apiConfig.basePath}/authenticate`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ user: username, secret: totpCode }),
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(`Authentication failed: ${response.status}`);
      console.debug("Client successfully authenticated with server");
      localStorage.setItem(StorageKeys.USER, username);
      $isAuthenticated = true;
      apiConfig.update(
        (cfg) =>
          new Configuration({
            basePath: cfg.basePath,
            credentials: cfg.credentials,
          })
      );
      // Позиции и «дослушано» разделены по пользователю, если группа не задана вручную.
      const serverUser = response.headers.get("x-volna-user");
      setGroup(playbackGroup || serverUser || username);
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
      Неверный логин, код или пароль. При частых ошибках подождите пять минут.
    </p>
  {/if}
  <form on:submit|preventDefault={login}>
    <label for="username">Пользователь</label>
    <input
      type="text"
      name="username"
      id="username"
      inputmode="text"
      autocapitalize="none"
      autocorrect="off"
      autocomplete="username"
      placeholder="egor"
      required
      disabled={isLoggingIn}
      bind:value={username}
    />
    <label for="totp-code">Код Google Authenticator или пароль</label>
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
    <label for="playback-group">Группа воспроизведения</label>
    <input
      type="text"
      name="playback-group"
      id="playback-group"
      placeholder="по умолчанию — как пользователь"
      bind:value={playbackGroup}
    />
    <button id="login-button" disabled={isLoggingIn}>
      {isLoggingIn ? "Проверка…" : "Войти"}
    </button>
  </form>
</div>
