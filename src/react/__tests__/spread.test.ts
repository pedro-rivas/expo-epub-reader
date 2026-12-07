import { spreadColumns } from '../spread';

describe('spreadColumns', () => {
  it("shows two pages in 'auto' only on a landscape view of tablet size", () => {
    expect(spreadColumns('auto', 'paginated', 1376, 1032)).toBe(2); // iPad 13" landscape
    expect(spreadColumns('auto', 'paginated', 1133, 744)).toBe(2); // iPad mini landscape
    expect(spreadColumns('auto', 'paginated', 1032, 1376)).toBe(1); // portrait
    expect(spreadColumns('auto', 'paginated', 866, 585)).toBe(2); // iPhone Duo unfolded, inside its safe area and the app's toolbar
    expect(spreadColumns('auto', 'paginated', 781, 585)).toBe(2); // the same, centred between equal side insets
    expect(spreadColumns('auto', 'paginated', 700, 600)).toBe(1); // a narrow window (iPad split view)
    expect(spreadColumns('auto', 'paginated', 874, 402)).toBe(1); // a phone on its side
    expect(spreadColumns('auto', 'paginated', 956, 440)).toBe(1); // the largest phone on its side
    expect(spreadColumns('auto', 'scrolled', 1376, 1032)).toBe(1); // scrolling is one column
  });

  it("follows 'none' and 'always'", () => {
    expect(spreadColumns('none', 'paginated', 1376, 1032)).toBe(1);
    expect(spreadColumns('always', 'paginated', 402, 874)).toBe(2);
    expect(spreadColumns('always', 'scrolled', 1376, 1032)).toBe(1);
  });
});
