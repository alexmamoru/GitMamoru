/** The icon of a pipeline's or job's status, as GitLab shows it. */
import {
  CircleCheck,
  CircleDashed,
  CirclePause,
  CirclePlay,
  CircleSlash,
  CircleX,
  Clock,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";

export function CiStatusIcon({
  status,
  allowFailure = false,
  size = 14,
}: {
  status: string;
  /** A failed job that may fail: a warning, not an error. */
  allowFailure?: boolean;
  size?: number;
}) {
  const { t } = useTranslation();
  const label = t(`pipelines.status.${status}`, { defaultValue: status });
  const icon = (() => {
    switch (status) {
      case "success":
        return <CircleCheck size={size} className="text-success" />;
      case "failed":
        return allowFailure ? (
          <TriangleAlert size={size} className="text-warning" />
        ) : (
          <CircleX size={size} className="text-danger" />
        );
      case "running":
        return (
          <LoaderCircle size={size} className="animate-spin text-accent" />
        );
      case "canceled":
      case "skipped":
        return <CircleSlash size={size} className="text-muted" />;
      case "manual":
        return <CirclePlay size={size} className="text-muted" />;
      case "scheduled":
        return <Clock size={size} className="text-muted" />;
      case "waiting_for_resource":
        return <CirclePause size={size} className="text-warning" />;
      default:
        return <CircleDashed size={size} className="text-warning" />;
    }
  })();
  return (
    <span className="inline-flex shrink-0" role="img" aria-label={label}>
      {icon}
    </span>
  );
}
