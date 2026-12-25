import { describe, expect, it } from 'vitest';
import { hasUsableText, parseCvOutput } from '../src/core/cv-parser';

describe('parseCvOutput', () => {
  it('extracts markdown between <<cv:start>> and <<cv:end>> markers', () => {
    const reply = [
      'Reading your CV...',
      '<<cv:start>>',
      '# CV -- Alex Chen',
      '',
      '## Skills',
      '- TypeScript',
      '<<cv:end>>',
    ].join('\n');

    const result = parseCvOutput(reply);

    expect(result.kind).toBe('cv');
    if (result.kind === 'cv') {
      expect(result.markdown).toBe('# CV -- Alex Chen\n\n## Skills\n- TypeScript');
    }
  });

  it('ignores narration outside the markers', () => {
    const reply = 'Here is the result\n<<cv:start>>\n# CV -- Jane\n<<cv:end>>\nDone!';

    const result = parseCvOutput(reply);

    expect(result.kind).toBe('cv');
    if (result.kind === 'cv') {
      expect(result.markdown).toBe('# CV -- Jane');
    }
  });

  it('extracts the seed when present', () => {
    const reply = [
      '<<cv:start>>',
      '# CV -- Jane',
      '<<cv:end>>',
      '<<cv:seed>>{"title":"Backend Engineer","roles":["Backend"],"location":"Jakarta"}',
    ].join('\n');

    const result = parseCvOutput(reply);

    expect(result.kind).toBe('cv');
    if (result.kind === 'cv') {
      expect(result.seed).toEqual({
        title: 'Backend Engineer',
        roles: ['Backend'],
        location: 'Jakarta',
      });
    }
  });

  it('does not fail when the seed is malformed', () => {
    const reply = '<<cv:start>>\n# CV -- Jane\n<<cv:end>>\n<<cv:seed>>{not json}';

    const result = parseCvOutput(reply);

    expect(result.kind).toBe('cv');
    if (result.kind === 'cv') {
      expect(result.seed).toBeUndefined();
    }
  });

  it('returns an error result for the <<cv:error>> marker', () => {
    const result = parseCvOutput('<<cv:error>>{"reason":"unreadable"}');

    expect(result).toEqual({ kind: 'error', reason: 'unreadable' });
  });

  it('returns an error result for the <<cv:error>> marker without JSON', () => {
    const result = parseCvOutput('<<cv:error>>');

    expect(result.kind).toBe('error');
  });

  it('falls back to the whole reply when markers are missing', () => {
    const result = parseCvOutput('  # CV -- Raw\n\n## Skills\n- Go  ');

    expect(result).toEqual({ kind: 'cv', markdown: '# CV -- Raw\n\n## Skills\n- Go' });
  });

  it('returns an error when the reply is empty', () => {
    expect(parseCvOutput('   \n  ').kind).toBe('error');
  });
});

describe('hasUsableText', () => {
  it('rejects empty or whitespace-only text', () => {
    expect(hasUsableText('')).toBe(false);
    expect(hasUsableText('   \n\t  ')).toBe(false);
  });

  it('rejects text below the minimum length (scanned PDF)', () => {
    expect(hasUsableText('Page 1 of 2')).toBe(false);
  });

  it('accepts text with enough content', () => {
    const cv =
      'Alex Chen\nSoftware Engineer\nExperience: 6 years building ML systems and web apps in Jakarta.';
    expect(hasUsableText(cv)).toBe(true);
  });
});
