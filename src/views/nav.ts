import { $ } from '../lib/dom';
import { drawBadge, drawFeed, loadFeed } from './feed';
import { drawHistory } from './history';
import { drawPartners } from './partners';
import { drawTrends } from './trends';

/** Shows one tab (or the sign-in gate) and draws it. */
export function setView(name) {
  ['Gate', 'Trends', 'Train', 'Build', 'History', 'Feed', 'Partners'].forEach(v => {
    $('v' + v).hidden = v !== name;
    if (v !== 'Gate') $('tab' + v).setAttribute('aria-pressed', String(v === name));
  });
  $('nav').hidden = name === 'Gate';
  drawBadge();
  if (name === 'Trends') drawTrends();
  if (name === 'History') drawHistory();
  if (name === 'Feed') {
    drawFeed();
    loadFeed();
  }
  if (name === 'Partners') drawPartners();
  window.scrollTo(0, 0);
}
