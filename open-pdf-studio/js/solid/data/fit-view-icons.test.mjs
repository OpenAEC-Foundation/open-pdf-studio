import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitPageIcon, fitWidthIcon, fullscreenIcon, actualSizeIcon } from './ribbonIcons.js';

test('fit page, fit width, actual size and fullscreen have distinct artwork', () => {
  const icons = [fitPageIcon, fitWidthIcon, fullscreenIcon, actualSizeIcon];
  assert.equal(new Set(icons).size, icons.length);
});

test('fit icons inherit the toolbar foreground in every theme', () => {
  for (const svg of [fitPageIcon, fitWidthIcon]) {
    assert.match(svg, /stroke="currentColor"/);
    assert.match(svg, /viewBox="0 0 24 24"/);
    assert.doesNotMatch(svg, /(?:fill|stroke)="(?!none"|currentColor")[^"]+"/);
  }
});
