// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AtsCompanyPicker from '../entrypoints/app/settings/AtsCompanyPicker';
import { clearAtsCache } from '../src/core/ats-registry';
import type { AtsCompany } from '../src/core/preferences';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const DATA: Record<string, { name: string; url: string }[]> = {
  greenhouse: [{ name: 'Acme Greenhouse', url: 'https://job-boards.greenhouse.io/acme' }],
  lever: [{ name: 'Beta Lever', url: 'https://jobs.lever.co/beta' }],
  ashby: [{ name: 'Gamma Ashby', url: 'https://jobs.ashbyhq.com/gamma' }],
  workable: [{ name: 'Delta Workable', url: 'https://apply.workable.com/delta' }],
  smartrecruiters: [{ name: 'Epsilon SR', url: 'https://careers.smartrecruiters.com/eps' }],
};

/** Biarkan promise/effect React selesai sampai kondisi terpenuhi. */
async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout');
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
  }
}

function findButton(container: HTMLElement, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent ?? '').includes(text),
  );
  if (!btn) throw new Error(`Tombol "${text}" tidak ditemukan`);
  return btn;
}

describe('AtsCompanyPicker', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearAtsCache();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.stubGlobal('chrome', {
      runtime: { getURL: (p: string) => `chrome-extension://test/${p}` },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        const kind = Object.keys(DATA).find((k) => url.endsWith(`ats-companies/${k}.json`));
        if (!kind) return new Response('missing', { status: 404 });
        return new Response(JSON.stringify(DATA[kind]), { status: 200 });
      }),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    clearAtsCache();
  });

  it('does not fetch until the picker is opened (lazy)', async () => {
    await act(async () => {
      root.render(createElement(AtsCompanyPicker, { selected: [], onChange: () => {} }));
    });
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => {
      findButton(container, 'Buka picker').click();
    });
    await waitFor(() => (fetch as any).mock.calls.length === 5);
  });

  it('loads and shows companies after opening the picker (regression: stuck loading)', async () => {
    const onChange = vi.fn<(next: AtsCompany[]) => void>();
    await act(async () => {
      root.render(createElement(AtsCompanyPicker, { selected: [], onChange }));
    });
    await act(async () => {
      findButton(container, 'Buka picker').click();
    });
    await waitFor(() => container.textContent?.includes('Menampilkan') ?? false);

    expect(container.textContent).toContain('Menampilkan 5 dari 5 hasil');
    expect(container.textContent).toContain('Acme Greenhouse');
    expect(container.textContent).not.toContain('Memuat daftar perusahaan ATS...');

    // Pilih hasil yang tampil -> onChange dipanggil dengan 5 perusahaan (format {name,url}).
    await act(async () => {
      findButton(container, 'Pilih hasil yang tampil').click();
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0]).toHaveLength(5);
    expect(onChange.mock.calls[0]![0][0]).toEqual({
      name: 'Acme Greenhouse',
      url: 'https://job-boards.greenhouse.io/acme',
    });
  });

  it('filters by search query and ATS kind without refetching', async () => {
    await act(async () => {
      root.render(createElement(AtsCompanyPicker, { selected: [], onChange: () => {} }));
    });
    await act(async () => {
      findButton(container, 'Buka picker').click();
    });
    await waitFor(() => container.textContent?.includes('Menampilkan') ?? false);

    const select = container.querySelector('select')!;
    await act(async () => {
      select.value = 'lever';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.textContent).toContain('Menampilkan 1 dari 1 hasil');
    expect(container.textContent).toContain('Beta Lever');
    expect(container.textContent).not.toContain('Acme Greenhouse');
    expect((fetch as any).mock.calls.length).toBe(5);
  });
});
