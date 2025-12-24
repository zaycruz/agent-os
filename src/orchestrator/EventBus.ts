import { EventEmitter } from "events";
import type { RunEvent } from "../types.js";

class TypedEventEmitter extends EventEmitter {
  emit(event: "event", data: RunEvent): boolean {
    return super.emit(event, data);
  }

  on(event: "event", listener: (data: RunEvent) => void): this {
    return super.on(event, listener);
  }

  off(event: "event", listener: (data: RunEvent) => void): this {
    return super.off(event, listener);
  }
}

export const eventEmitter = new TypedEventEmitter();

