import {
  exceedsInboxReportImageBytes,
  exceedsInboxReportImages,
} from '../domain/inbox-report.policy';

/** The two bounds a sender meets: the last count and size taken, and the first refused. */
describe('what a report carries', () => {
  it('is four pictures, not five', () => {
    expect(exceedsInboxReportImages(4)).toBe(false);
    expect(exceedsInboxReportImages(5)).toBe(true);
  });

  it('is a picture of 5 MB, not a byte more', () => {
    expect(exceedsInboxReportImageBytes(5 * 1024 * 1024)).toBe(false);
    expect(exceedsInboxReportImageBytes(5 * 1024 * 1024 + 1)).toBe(true);
  });
});
