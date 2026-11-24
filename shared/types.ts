export type Phase = 'PREPARING' | 'RUNNING' | 'ENDED';
export interface Part { label: string; prompt: string; row: number; col: number }
export interface Question { no: string; parts: Part[] }
export interface Snapshot { spreadsheetId: string; sheetId: number; sheetTitle: string; title: string; questions: Question[] }
export interface Activity { id: string; owner: string; title: string; phase: Phase; snapshot: Snapshot; selected: string[]; duration: number | null; deadline: number | null }
export interface Group { activity: string; number: number; name: string | null; sid: string | null }
export interface Submission { activity: string; no: string; groupNo: number; answers: string[]; rank: number }
export interface Job { activity: string; no: string; status: 'PENDING' | 'WRITING' | 'SUCCEEDED' | 'FAILED'; error: string | null; attempts: number }
export interface Session { id: string; owner: string | null; activity: string | null; groupNo: number | null }
export interface ActivityView {
  id: string; title: string; phase: Phase; deadline: number | null; duration: number | null;
  selected: string[]; questions: Question[]; isTeacher: boolean; joinedCount?: number;
  groups: { number: number; name: string | null; available: boolean }[];
  mine: { number: number; name: string | null } | null;
  submissions: (Omit<Submission, 'rank'> & { rank?: number })[]; jobs: Job[];
}
