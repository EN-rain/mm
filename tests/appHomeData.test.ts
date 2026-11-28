import test from 'node:test';
import assert from 'node:assert/strict';
import { DESKTOP_APPS } from '../src/components/desktop/types';
import {
  APP_HOME_CONTENT,
  createInitialAppViews,
  getAppHomeContent,
  hasCompleteAppHomeCatalog,
} from '../src/components/desktop/appHomeData';

test('every desktop application opens in home mode by default', () => {
  const views = createInitialAppViews();
  for (const app of DESKTOP_APPS) {
    assert.equal(views[app.id], 'home');
  }
});

test('all desktop apps have complete cloned-repository home metadata and GitHub links', () => {
  assert.equal(hasCompleteAppHomeCatalog(), true);
  for (const app of DESKTOP_APPS) {
    const info = getAppHomeContent(app.id);
    assert.ok(info.repoUrl.startsWith('https://github.com/EN-rain/'));
    assert.ok(info.subtitle.length > 4);
    assert.ok(info.headline.length > 10);
    assert.ok(info.overview.length > 30);
    assert.equal(info.highlights.length, 3);
    assert.ok(info.stack.length >= 4);
    assert.equal(APP_HOME_CONTENT[app.id].id, app.id);

    if (app.id === 'auvrynt') {
      assert.equal(app.repo, 'EN-rain/Auvrynt');
      assert.equal(info.repoUrl, 'https://github.com/EN-rain/Auvrynt');
      assert.equal(info.hasDemo, false);
      assert.equal(info.ctaLabel, 'View on GitHub');
    } else if (app.id === 'tsukiai') {
      assert.equal(info.hasDemo, true);
      assert.equal(info.ctaLabel, 'Chat with Tsuki');
    } else {
      assert.equal(info.hasDemo, true);
      assert.equal(info.ctaLabel, 'Demo');
    }
  }
});
