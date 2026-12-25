import { upsertJobs } from '../db/db';
import type { EmploymentType, ScrapedJob } from '../scrapers/types';
import type { ScrapePageResult } from '../scrapers/jobstreet_content_scraper';

const VALID_EMP_TYPES = new Set<EmploymentType>([
    'full_time',
    'part_time',
    'contract',
    'temporary',
    'internship',
]);

function toEpochMs(raw: string | undefined): number | undefined {
    if (!raw) return undefined;
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : undefined;
}

function toJobRecord(raw: ScrapePageResult['jobs'][number]): ScrapedJob {
    const emp = raw.employmentType && VALID_EMP_TYPES.has(raw.employmentType as EmploymentType)
        ? (raw.employmentType as EmploymentType)
        : undefined;
    const desc = [
        raw.salary ? `Gaji: ${raw.salary}` : '',
        raw.description ?? '',
    ]
        .filter(Boolean)
        .join('\n\n');

    return {
        source: 'jobstreet',
        jobId: raw.jobId,
        url: raw.url,
        title: raw.title,
        company: raw.company,
        location: raw.location,
        description: desc || undefined,
        postedAt: toEpochMs(raw.postedAt),
        employmentType: emp,
        workplaceType: raw.workplaceType,
        isRemote: raw.isRemote,
    };
}

export interface JobStreetTabScanSummary {
    mode: ScrapePageResult['mode'];
    dataSource: ScrapePageResult['dataSource'];
    found: number;
    added: number;
    updated: number;
    tabUrl: string;
    /** Hasil scrape sesi ini (untuk ditampilkan langsung di Side Panel). */
    jobs: ScrapedJob[];
}

/**
 * @param predicate Bila diberikan, `passesPreferences` ikut dihitung saat upsert
 *   sehingga job hasil scrape langsung punya status "lolos preferensi".
 */
export async function scanOpenJobStreetTab(opts: {
    predicate?: (job: ScrapedJob) => boolean;
    prefsHash?: string;
} = {}): Promise<JobStreetTabScanSummary> {
    const focusedTabs = await chrome.tabs.query({
        url: 'https://*.jobstreet.com/*',
        lastFocusedWindow: true,
    });
    const allTabs =
        focusedTabs.length > 0
            ? focusedTabs
            : await chrome.tabs.query({ url: 'https://*.jobstreet.com/*' });

    const target = allTabs.find((t) => t.active) ?? allTabs[0];

    if (!target?.id) {
        throw new Error('Tidak ada tab JobStreet yang terbuka. Buka id.jobstreet.com terlebih dulu.');
    }

    let response: { ok: boolean; result?: ScrapePageResult; error?: string };
    try {
        response = await chrome.tabs.sendMessage(target.id, {
            type: 'CAREEROPS_SCRAPE_JOBSTREET',
        });
    } catch {
        throw new Error(
            'Content script belum aktif di tab JobStreet. Refresh halaman JobStreet lalu coba lagi.',
        );
    }

    if (!response?.ok || !response.result) {
        throw new Error(response?.error ?? 'Gagal membaca halaman JobStreet.');
    }

    const { mode, dataSource, jobs, detail } = response.result;
    const rawList = mode === 'detail' && detail ? [detail] : jobs;
    if (rawList.length === 0) {
        throw new Error('Tidak ada lowongan ditemukan di tab JobStreet yang terbuka.');
    }

    const normalized = rawList.map(toJobRecord);
    const { added, updated } = await upsertJobs(normalized, opts);

    return {
        mode,
        dataSource,
        found: normalized.length,
        added,
        updated,
        tabUrl: target.url ?? '',
        jobs: normalized,
    };
}