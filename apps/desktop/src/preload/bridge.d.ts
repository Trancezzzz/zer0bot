import type { Zer0botBridge } from '@zer0bot/core';

declare global {
  interface Window {
    zer0bot: Zer0botBridge;
  }
}
