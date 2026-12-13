'use client';

import { useEffect, useRef } from 'react';

const WIDGET_ID = 'e638b2d231524d52949d315d6800a565';
const SRC = 'https://widgets.cleverhumanizer.ai/widget.js';

/**
 * Clever Humanizer widget (set up in Clever's dashboard for TaskTrack's URL).
 * The script is added each time the widget mounts, so it also finds the box after in-app navigation.
 */
export function CleverWidget() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = box.current;
    if (!host) return;
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    host.appendChild(s);
    return () => {
      s.remove();
    };
  }, []);
  return (
    <div ref={box}>
      <div data-clever-widget={WIDGET_ID} data-theme="light" />
    </div>
  );
}
