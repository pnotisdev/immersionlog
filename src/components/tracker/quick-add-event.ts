"use client";

export const QUICK_ADD_EVENT = "immersionlog:quick-add";

/** Open the quick-add dialog from anywhere (sidebar button, mobile +, a timer's menu). */
export function openQuickAdd() {
  window.dispatchEvent(new Event(QUICK_ADD_EVENT));
}
