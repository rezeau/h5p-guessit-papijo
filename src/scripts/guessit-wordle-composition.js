/* global WeakMap */
const WordleUtils = require('./guessit-wordle-utils');

/**
 * Own composition state per Wordle field. Focus can synchronously end composition,
 * so advancement must be recorded before invoking the caller's focus callback.
 * @param {object} callbacks Editable, advance and accepted callbacks.
 * @returns {object} Composition event handlers; input returns whether it handled the edit.
 */
module.exports = function (callbacks) {
  const sessions = new WeakMap();
  const start = function (field) {
    const session = {
      active: true, advanced: false, pending: false,
      deletion: false, letter: ''
    };
    sessions.set(field, session);
    return session;
  };
  const advance = function (field, session) {
    // This is an advancement reservation, even when no next blank exists.
    session.advanced = true;
    callbacks.advance(field);
  };
  return {
    start,
    beforeInput: function (field, event) {
      const session = sessions.get(field);
      // A fresh user edit may repeat the same letter. Do not retain a stale
      // completion token across that edit; composition-final events retain it.
      if (session && !session.active && !event.isComposing &&
        field.ownerDocument.activeElement === field &&
        !/Composition/.test(event.inputType || '')) {
        sessions.delete(field);
      }
    },
    input: function (field, event) {
      let session = sessions.get(field);
      const composing = Boolean(event.isComposing || (session && session.active));
      const deletion = /^delete/i.test(event.inputType || '');
      if (!callbacks.editable(field)) {
        return true;
      }
      if (composing && !session) {
        session = start(field);
      }
      if (deletion) {
        if (session) {
          session.deletion = true;
          session.pending = false;
        }
        return true;
      }
      if (!session) {
        return false;
      }
      const letter = WordleUtils.normalizeInputLetter(field.value);
      if (session.active) {
        // Never rewrite preedit text, including invalid/multi-letter preedit.
        const insertion = /^insert/.test(event.inputType || '');
        if (insertion) {
          session.deletion = false;
        }
        if (letter && insertion && !session.advanced && !session.deletion) {
          advance(field, session);
        }
        return true;
      }
      if (session.pending) {
        if (event.isComposing) {
          return true;
        }
        // A final native input may carry a revised accent. Reconcile only the
        // session owner, never the active (possibly next) field.
        field.value = letter;
        session.letter = letter;
        if (letter && !session.advanced && !session.deletion &&
          /^insert/.test(event.inputType || '')) {
          callbacks.accepted();
          advance(field, session);
        }
        return true;
      }
      sessions.delete(field);
      return false;
    },
    end: function (field) {
      const session = sessions.get(field);
      if (!session || !session.active) {
        return;
      }
      session.active = false;
      session.pending = true;
      if (!callbacks.editable(field)) {
        return;
      }
      // Read the owner's actual value, not composition data or activeElement.
      session.letter = WordleUtils.normalizeInputLetter(field.value);
      field.value = session.letter;
      if (session.letter) {
        callbacks.accepted();
        if (!session.advanced && !session.deletion) {
          advance(field, session);
        }
      }
    }
  };
};
