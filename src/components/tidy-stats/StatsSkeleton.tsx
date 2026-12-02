import { StatsSkeleton as SharedStatsSkeleton } from '../analytics-kit/StatsSkeleton';
import styles from './TidyStatsDashboard.module.css';

export function StatsSkeleton() {
  return <SharedStatsSkeleton classes={styles} />;
}
