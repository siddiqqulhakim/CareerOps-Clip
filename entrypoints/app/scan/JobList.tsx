import type { JobRecord } from '../../../src/db/db';
import JobCard from './JobCard';

interface Props {
  jobs: JobRecord[];
  briefHash: string;
  triagingId: string | null;
  triageDisabled: boolean;
  onTriage: (job: JobRecord) => void;
  onDismiss: (job: JobRecord, next: boolean) => void;
  onApplied: (job: JobRecord, next: boolean) => void;
}

export default function JobList({ jobs, briefHash, triagingId, triageDisabled, onTriage, onDismiss, onApplied }: Props) {
  if (jobs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
        Belum ada job untuk ditampilkan.
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {jobs.map((job) => (
        <JobCard
          key={job.id}
          job={job}
          stale={Boolean(job.triage && job.triage.briefHash !== briefHash)}
          triaging={triagingId === job.id}
          triageDisabled={triageDisabled}
          onTriage={onTriage}
          onDismiss={onDismiss}
          onApplied={onApplied}
        />
      ))}
    </div>
  );
}
