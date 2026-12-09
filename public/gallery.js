/* Project photos open only on request. No autoplay or background image downloads. */
(() => {
  'use strict';

  const start = () => {
    const dialog = document.getElementById('project-dialog');
    const photo = document.getElementById('project-full-image');
    const caption = document.getElementById('project-caption');
    const counter = document.getElementById('project-counter');
    const previous = document.getElementById('project-previous');
    const next = document.getElementById('project-next');
    const close = document.getElementById('project-close');
    const status = document.getElementById('project-image-status');
    const thumbnails = [...document.querySelectorAll('[data-project-index][data-full]')]
      .sort((a, b) => Number(a.dataset.projectIndex) - Number(b.dataset.projectIndex));

    if (!thumbnails.length) return;

    let currentIndex = 0;
    let opener = null;
    let pressedOutside = false;

    const imageUrl = (thumbnail) => {
      try {
        const url = new URL(thumbnail.dataset.full, window.location.href);
        return ['https:', 'http:'].includes(url.protocol) && url.origin === window.location.origin
          ? url.href
          : null;
      } catch {
        return null;
      }
    };

    const display = (index) => {
      if (!photo || !dialog?.open) return;
      currentIndex = (index + thumbnails.length) % thumbnails.length;
      const thumbnail = thumbnails[currentIndex];
      const url = imageUrl(thumbnail);

      if (caption) caption.textContent = thumbnail.dataset.caption || '';
      if (counter) counter.textContent = `${currentIndex + 1} of ${thumbnails.length}`;
      if (status) status.textContent = '';
      photo.hidden = false;
      photo.alt = thumbnail.dataset.alt || thumbnail.dataset.caption || 'Cool Runnings project photo';

      for (const dimension of ['width', 'height']) {
        const value = Number.parseInt(thumbnail.dataset[dimension], 10);
        if (Number.isFinite(value) && value > 0) photo.setAttribute(dimension, String(value));
        else photo.removeAttribute(dimension);
      }

      if (url) photo.src = url;
      else {
        photo.removeAttribute('src');
        photo.hidden = true;
        if (status) status.textContent = 'This photo could not load. Please try another.';
      }
    };

    thumbnails.forEach((thumbnail, index) => {
      thumbnail.addEventListener('click', (event) => {
        event.preventDefault();
        if (!dialog || !photo || typeof dialog.showModal !== 'function') {
          const url = imageUrl(thumbnail);
          if (url) window.open(url, '_blank', 'noopener,noreferrer');
          return;
        }
        opener = thumbnail;
        if (!dialog.open) dialog.showModal();
        document.body.classList.add('gallery-open');
        display(index);
      });
    });

    if (!dialog || !photo) return;

    photo.addEventListener('error', () => {
      if (!dialog.open) return;
      photo.hidden = true;
      if (status) status.textContent = 'This photo could not load. Please try another.';
    });
    photo.addEventListener('load', () => {
      if (!dialog.open) return;
      photo.hidden = false;
      if (status) status.textContent = '';
    });

    if (previous) {
      if (!previous.hasAttribute('aria-label')) previous.setAttribute('aria-label', 'Previous photo');
      previous.disabled = thumbnails.length < 2;
      previous.addEventListener('click', () => display(currentIndex - 1));
    }
    if (next) {
      if (!next.hasAttribute('aria-label')) next.setAttribute('aria-label', 'Next photo');
      next.disabled = thumbnails.length < 2;
      next.addEventListener('click', () => display(currentIndex + 1));
    }
    close?.addEventListener('click', () => dialog.close());

    dialog.addEventListener('keydown', (event) => {
      if (!dialog.open || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      display(currentIndex + (event.key === 'ArrowRight' ? 1 : -1));
    });

    const outside = (event) => {
      const bounds = dialog.getBoundingClientRect();
      return event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom;
    };
    dialog.addEventListener('pointerdown', (event) => {
      pressedOutside = event.target === dialog && outside(event);
    });
    dialog.addEventListener('click', (event) => {
      if (pressedOutside && event.target === dialog && outside(event)) dialog.close();
      pressedOutside = false;
    });
    dialog.addEventListener('close', () => {
      document.body.classList.remove('gallery-open');
      pressedOutside = false;
      photo.removeAttribute('src');
      if (status) status.textContent = '';
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    });
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
