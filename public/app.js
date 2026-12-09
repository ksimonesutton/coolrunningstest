/* Cool Runnings: small, progressive enhancements. No visitor tracking or form storage. */
(() => {
  'use strict';

  const start = () => {
    const body = document.body;
    const navToggle = document.getElementById('nav-toggle');
    const mobileNav = document.getElementById('mobile-nav');

    const setMenu = (open, returnFocus = false) => {
      if (!navToggle || !mobileNav) return;
      navToggle.setAttribute('aria-expanded', String(open));
      navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      mobileNav.hidden = !open;
      body.classList.toggle('menu-open', open);
      if (returnFocus) navToggle.focus({ preventScroll: true });
    };

    navToggle?.addEventListener('click', () => {
      setMenu(navToggle.getAttribute('aria-expanded') !== 'true');
    });
    mobileNav?.addEventListener('click', (event) => {
      if (event.target.closest('a, [data-enquiry]')) setMenu(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && navToggle?.getAttribute('aria-expanded') === 'true') {
        setMenu(false, true);
      }
    });

    const dialog = document.getElementById('enquiry-dialog');
    const form = document.getElementById('enquiry-form');
    const title = document.getElementById('enquiry-title');
    const intro = document.getElementById('enquiry-intro');
    const status = document.getElementById('enquiry-status');
    const ready = document.getElementById('whatsapp-ready');
    const whatsappLink = document.getElementById('whatsapp-open');
    const floatingContact = document.getElementById('floating-contact');
    const contactSection = document.getElementById('contact');
    const serviceNames = new Set(['Sales', 'Installation', 'Repairs', 'Maintenance']);
    let enquiryKind = 'quote';
    let previousFocus = null;
    let contactVisible = false;

    const syncFloatingContact = () => {
      if (floatingContact) floatingContact.hidden = contactVisible || Boolean(dialog?.open);
    };
    const clearPreparedMessage = () => {
      if (ready) ready.hidden = true;
      if (status) status.textContent = '';
      if (whatsappLink) whatsappLink.removeAttribute('href');
    };
    const openEnquiry = (trigger) => {
      if (!dialog || typeof dialog.showModal !== 'function') {
        // The telephone and WhatsApp links remain available without dialog support.
        document.getElementById('contact')?.scrollIntoView();
        return;
      }
      previousFocus = trigger;
      enquiryKind = trigger.dataset.kind === 'callout' ? 'callout' : 'quote';
      if (title) title.textContent = enquiryKind === 'callout' ? 'Request a call-out' : 'Let’s find your comfort.';
      if (intro) intro.textContent = enquiryKind === 'callout'
        ? 'Tell us what needs attention. We’ll confirm availability and any call-out charges with you.'
        : 'A few details help us understand your space. Continue to WhatsApp to send your enquiry.';
      const service = trigger.dataset.service;
      const serviceField = form?.elements.namedItem('service');
      if (serviceField && serviceNames.has(service)) serviceField.value = service;
      clearPreparedMessage();
      setMenu(false);
      if (!dialog.open) dialog.showModal();
      body.classList.add('dialog-open');
      syncFloatingContact();
    };

    document.querySelectorAll('[data-enquiry]').forEach((trigger) => {
      trigger.addEventListener('click', (event) => {
        event.preventDefault();
        openEnquiry(trigger);
      });
    });

    document.querySelectorAll('[data-dialog-close]').forEach((button) => {
      button.addEventListener('click', () => button.closest('dialog')?.close());
    });

    if (dialog) {
      let pressedOnBackdrop = false;
      const outsideDialog = (event) => {
        const bounds = dialog.getBoundingClientRect();
        return event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom;
      };
      dialog.addEventListener('pointerdown', (event) => {
        pressedOnBackdrop = event.target === dialog && outsideDialog(event);
      });
      dialog.addEventListener('click', (event) => {
        if (pressedOnBackdrop && event.target === dialog && outsideDialog(event)) dialog.close();
        pressedOnBackdrop = false;
      });
      dialog.addEventListener('close', () => {
        body.classList.remove('dialog-open');
        syncFloatingContact();
        if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
      });
    }

    if (form) {
      const changed = (event) => {
        clearPreparedMessage();
        if (typeof event.target.setCustomValidity === 'function') event.target.setCustomValidity('');
      };
      form.addEventListener('input', changed);
      form.addEventListener('change', changed);
      form.addEventListener('reset', clearPreparedMessage);

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        clearPreparedMessage();

        const getField = (name) => form.elements.namedItem(name);
        const read = (name, maximum) => String(getField(name)?.value || '').trim().slice(0, maximum);
        const name = read('name', 80);
        const service = read('service', 40);
        const area = read('area', 120);
        const message = read('message', 800);
        const urgency = read('urgency', 30);
        const consent = getField('contact-consent');

        getField('name')?.setCustomValidity(name ? '' : 'Please enter your name.');
        getField('area')?.setCustomValidity(area ? '' : 'Please enter your town or suburb.');
        getField('service')?.setCustomValidity(serviceNames.has(service) ? '' : 'Please choose a service.');
        consent?.setCustomValidity(consent.checked ? '' : 'Please confirm before continuing to WhatsApp.');
        if (!form.reportValidity()) return;

        const text = [
          enquiryKind === 'callout'
            ? 'Hi Cool Runnings, I would like to request a call-out.'
            : 'Hi Cool Runnings, I would like to request a quote.',
          '',
          `Name: ${name}`,
          `Service: ${service}`,
          `Area: ${area}`,
          `Timing: ${urgency === 'soon' ? 'Please contact me soon' : 'Flexible'}`,
          ...(message ? ['', `Details: ${message}`] : []),
          '',
          'Please confirm availability and any applicable charges.'
        ].join('\n');
        const url = `https://wa.me/27740904335?text=${encodeURIComponent(text)}`;

        // This only prepares a message. The visitor must press Send in WhatsApp.
        if (whatsappLink) {
          whatsappLink.href = url;
          whatsappLink.target = '_blank';
          whatsappLink.rel = 'noopener noreferrer';
          whatsappLink.textContent = 'Open WhatsApp';
        }
        if (ready) ready.hidden = false;
        if (status) status.textContent = 'Your message is ready. Send it in WhatsApp to request your visit. We will confirm availability and any charges.';
        try {
          window.open(url, '_blank', 'noopener,noreferrer');
        } catch {
          // The visible link is also available if a browser blocks the new window.
        }
      });
    }

    if (floatingContact && contactSection && 'IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        contactVisible = entries.some((entry) => entry.isIntersecting);
        syncFloatingContact();
      }, { threshold: 0 });
      observer.observe(contactSection);
    }

    const tabList = document.getElementById('space-tabs');
    if (tabList) {
      const tabs = [...tabList.querySelectorAll('[role="tab"][data-tab]')];
      const activateTab = (selected, focus = false) => {
        tabs.forEach((tab) => {
          const active = tab === selected;
          tab.setAttribute('aria-selected', String(active));
          tab.tabIndex = active ? 0 : -1;
          const panelId = tab.getAttribute('aria-controls') || `space-${tab.dataset.tab}`;
          const panel = document.getElementById(panelId);
          if (panel) panel.hidden = !active;
        });
        if (focus) selected.focus({ preventScroll: true });
      };
      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => activateTab(tab));
        tab.addEventListener('keydown', (event) => {
          let destination;
          if (event.key === 'ArrowRight') destination = (index + 1) % tabs.length;
          else if (event.key === 'ArrowLeft') destination = (index - 1 + tabs.length) % tabs.length;
          else if (event.key === 'Home') destination = 0;
          else if (event.key === 'End') destination = tabs.length - 1;
          else return;
          event.preventDefault();
          activateTab(tabs[destination], true);
        });
      });
      const selected = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];
      if (selected) activateTab(selected);
    }

    document.querySelectorAll('[data-scroll-top]').forEach((button) => {
      button.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
      });
    });

    const copyright = document.getElementById('copyright-year');
    if (copyright) copyright.textContent = String(new Date().getFullYear());
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
