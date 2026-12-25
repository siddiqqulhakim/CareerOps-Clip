import type { EmploymentType, SourceId } from '../core/preferences';

export type { SourceId, EmploymentType };

export type WorkplaceType = 'remote' | 'hybrid' | 'onsite';

export interface ScrapedJob {
  source: SourceId;
  jobId: string;
  url: string;
  title: string;
  company: string;
  location: string;
  description?: string;
  postedAt?: number;
  employmentType?: EmploymentType;
  workplaceType?: WorkplaceType;
  isRemote?: boolean;
}

export interface FetchJobsOptions {
  keywords: string[];
  maxPages: number;
  maxPostings: number;
  signal?: AbortSignal;
}

export interface ScraperSource {
  id: SourceId;
  label: string;
  fetchJobs(opts: FetchJobsOptions): Promise<ScrapedJob[]>;
}
