'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const createComposition = require('../src/scripts/guessit-wordle-composition');

const createHarness = function (onAdvance) {
  const doc = { activeElement: null };
  const fields = [0, 1, 2].map(function () {
    return { value: '', disabled: false, readOnly: false, ownerDocument: doc };
  });
  const advances = [];
  let accepted = 0;
  const controller = createComposition({
    editable: field => !field.disabled && !field.readOnly,
    accepted: function () { accepted++; },
    advance: function (field) {
      advances.push(field);
      if (onAdvance) {
        onAdvance(controller, field);
      }
      doc.activeElement = fields[fields.indexOf(field) + 1] || field;
    }
  });
  doc.activeElement = fields[0];
  return { controller, fields, advances, doc, accepted: () => accepted };
};

const composingInput = { isComposing: true, inputType: 'insertCompositionText' };

test('advances once before a synchronous compositionend without rewriting preedit', function () {
  const harness = createHarness(function (controller, field) {
    assert.equal(field.value, 'e\u0301');
    controller.end(field);
  });
  const { controller, fields, advances } = harness;
  controller.start(fields[0]);
  fields[0].value = 'e\u0301';
  assert.equal(controller.input(fields[0], composingInput), true);
  assert.equal(fields[0].value, 'É');
  controller.input(fields[0], {}); // Existing synthetic completion input.
  controller.beforeInput(fields[0], { inputType: 'insertText' });
  controller.input(fields[0], { inputType: 'insertText', isComposing: false });
  assert.deepEqual(advances, [fields[0]]);
});

test('delayed accent updates stay on the owner and completion cannot steal focus', function () {
  const { controller, fields, doc, advances } = createHarness();
  controller.start(fields[0]);
  fields[0].value = 'e';
  controller.input(fields[0], composingInput);
  assert.equal(fields[0].value, 'e');
  assert.equal(doc.activeElement, fields[1]);
  controller.start(fields[1]);
  fields[1].value = 'a';
  controller.input(fields[1], composingInput);
  fields[0].value = 'e\u0301';
  controller.input(fields[0], composingInput);
  assert.equal(fields[0].value, 'e\u0301');
  controller.end(fields[0]);
  controller.input(fields[0], {});
  assert.equal(fields[0].value, 'É');
  assert.equal(fields[1].value, 'a');
  assert.equal(doc.activeElement, fields[2]);
  assert.deepEqual(advances, [fields[0], fields[1]]);
});

test('continuous repeated letters have independent sessions in successive fields', function () {
  const { controller, fields, advances } = createHarness();
  fields.forEach(function (field) {
    controller.start(field);
    field.value = 'a';
    controller.input(field, composingInput);
    controller.end(field);
    controller.input(field, { inputType: 'insertCompositionText', isComposing: false });
    assert.equal(field.value, 'A');
  });
  assert.deepEqual(advances, fields);
});

test('invalid preedit is untouched and a valid completion advances only once', function () {
  const { controller, fields, advances } = createHarness();
  controller.start(fields[0]);
  for (const value of ['', '\u0301', 'ab', '1']) {
    fields[0].value = value;
    controller.input(fields[0], composingInput);
    assert.equal(fields[0].value, value);
  }
  assert.equal(advances.length, 0);
  fields[0].value = 'é';
  controller.end(fields[0]);
  controller.input(fields[0], {});
  assert.equal(fields[0].value, 'É');
  assert.deepEqual(advances, [fields[0]]);
});

test('deletion never advances, including a composing deletion leaving a letter', function () {
  const { controller, fields, advances } = createHarness();
  fields[0].value = 'a';
  assert.equal(controller.input(fields[0], { inputType: 'deleteContentBackward' }), true);
  controller.start(fields[0]);
  controller.input(fields[0], { inputType: 'deleteContentBackward', isComposing: true });
  controller.end(fields[0]);
  controller.input(fields[0], {});
  assert.equal(advances.length, 0);
});

test('locked and readonly owners are never rewritten or advanced', function () {
  const { controller, fields, advances } = createHarness();
  for (const property of ['disabled', 'readOnly']) {
    const field = fields[0];
    controller.start(field);
    field[property] = true;
    field.value = 'É';
    controller.input(field, composingInput);
    controller.end(field);
    controller.input(field, {});
    assert.equal(field.value, 'É');
    field[property] = false;
  }
  assert.equal(advances.length, 0);
});

test('ordinary input falls through; a new edit can repeat a completed letter', function () {
  const { controller, fields, doc } = createHarness();
  fields[0].value = 'a';
  assert.equal(controller.input(fields[0], { inputType: 'insertText' }), false);
  controller.start(fields[0]);
  controller.input(fields[0], composingInput);
  controller.end(fields[0]);
  doc.activeElement = fields[0];
  controller.beforeInput(fields[0], { inputType: 'insertText', isComposing: false });
  fields[0].value = 'a';
  assert.equal(controller.input(fields[0], { inputType: 'insertText' }), false);
});

test('a revised final input reconciles the owner without another advancement', function () {
  const { controller, fields, advances } = createHarness();
  controller.start(fields[0]);
  fields[0].value = 'e';
  controller.input(fields[0], composingInput);
  controller.end(fields[0]);
  fields[0].value = 'é';
  controller.input(fields[0], { inputType: 'insertText', isComposing: false });
  assert.equal(fields[0].value, 'É');
  assert.deepEqual(advances, [fields[0]]);
});

test('a late committed letter after an empty completion advances once', function () {
  const { controller, fields, advances } = createHarness();
  controller.start(fields[0]);
  controller.end(fields[0]);
  controller.input(fields[0], {});
  assert.equal(advances.length, 0);
  fields[0].value = 'é';
  controller.input(fields[0], { inputType: 'insertCompositionText', isComposing: false });
  controller.input(fields[0], { inputType: 'insertText', isComposing: false });
  assert.equal(fields[0].value, 'É');
  assert.deepEqual(advances, [fields[0]]);
});

test('late composing updates after completion are not prematurely rewritten', function () {
  const { controller, fields, advances } = createHarness();
  controller.start(fields[0]);
  fields[0].value = 'e';
  controller.input(fields[0], composingInput);
  controller.end(fields[0]);
  fields[0].value = 'e\u0301';
  controller.input(fields[0], composingInput);
  assert.equal(fields[0].value, 'e\u0301');
  controller.input(fields[0], { inputType: 'insertText', isComposing: false });
  assert.equal(fields[0].value, 'É');
  assert.deepEqual(advances, [fields[0]]);
});
