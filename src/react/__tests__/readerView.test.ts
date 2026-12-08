/**
 * Which view <EpubReader> renders. The shell restores the reading position whenever this
 * changes, so every setting that swaps the view must show up here: a page-turn switch
 * from slide to curl used to swap the view without a restore and reopen the book at its
 * start.
 */
import { readerView } from '../readerView';

describe('readerView', () => {
  it('scrolls in the scrolled flow, whatever the page turn', () => {
    expect(readerView('scrolled', 'slide', false, true)).toBe('scrolled');
    expect(readerView('scrolled', 'curl', true, true)).toBe('scrolled');
  });

  it('switches views between slide and curl (so the shell must restore the position)', () => {
    const slide = readerView('paginated', 'slide', false, true);
    const curl = readerView('paginated', 'curl', false, true);
    expect(slide).toBe('paged');
    expect(curl).toBe('pagedUI');
    expect(slide).not.toBe(curl);
  });

  it('keeps the UI-thread pager for both turns when the experiment asks for it', () => {
    expect(readerView('paginated', 'slide', true, true)).toBe('pagedUI');
    expect(readerView('paginated', 'curl', true, true)).toBe('pagedUI');
  });

  it('slides with the Animated pager when the UI-thread pager is not installed', () => {
    expect(readerView('paginated', 'curl', false, false)).toBe('paged');
    expect(readerView('paginated', 'slide', true, false)).toBe('paged');
  });
});
