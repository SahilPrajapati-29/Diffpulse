export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Confidence = 'high' | 'medium' | 'low';

export interface SecurityFinding {
  id: string;
  ruleId: string;
  severity: Severity;
  confidence: Confidence;
  title: string;
  description: string;
  filePath: string;
  line: number;
  evidence: string;
  recommendation: string;
  source: 'static' | 'osv' | 'ai';
  introducedInPr?: boolean;
}

export interface DependencyAdvisory {
  id: string;
  aliases: string[];
  packageName: string;
  version: string;
  ecosystem: 'npm';
  severity: Severity;
  summary: string;
  fixedVersion: string | null;
  referenceUrl: string | null;
  isDirect: boolean;
}

export interface DependencyChangeNotice {
  packageName: string;
  previousVersion: string | null;
  newVersion: string;
  changeType: 'added' | 'updated';
  isDirect: boolean;
  resolved: boolean;
}

export interface DependencyAuditResult {
  status: 'completed' | 'partial' | 'unavailable' | 'no_changes';
  lockfileFound: boolean;
  checkedPackages: number;
  advisories: DependencyAdvisory[];
  newPackages: DependencyChangeNotice[];
  unresolvedRanges: DependencyChangeNotice[];
  warnings: string[];
  checkedAt: string;
}
