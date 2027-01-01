import type { Protocol, WebContents } from 'electron';
import { creationFrameUrl } from '../../shared/creationWeb';
import cardRuntime from './frameRuntime.js?raw';

// The scheme serves a single fixed, opaque sandbox. No user markup in the
// protocol response, no file mapping, preload, cookies or privileged scheme flags.
const policy = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'none'",
  "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", "img-src data: blob:",
  "media-src data: blob:", "font-src data:", "connect-src 'none'", "worker-src 'none'",
  'sandbox allow-scripts',
].join('; ');

export function registerCreationFrame(protocol: Protocol) {
  protocol.handle('asterium-card', request => {
    if (request.url !== creationFrameUrl || request.method !== 'GET') return new Response(null, { status: 404 });
    return new Response('<!doctype html><meta charset="UTF-8"><script>' + cardRuntime + '</script>', {
      headers: {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy,
        'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-DNS-Prefetch-Control': 'off',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), serial=(), clipboard-read=(), clipboard-write=(), payment=(), fullscreen=()',
      },
    });
  });
}

export function guardCreationNavigation(contents: WebContents) {
  contents.on('will-frame-navigate', event => {
    if (event.isMainFrame) {
      if (event.url.startsWith('asterium-card:')) event.preventDefault();
      return;
    }
    if (event.initiator?.url.startsWith('asterium-card:') || event.frame?.url.startsWith('asterium-card:')) {
      event.preventDefault();
    }
  });
}
