/**
 * Resolve a human-readable "left type" label (e.g. Resignation, Termination, Absconded, Manual)
 * for an inactive or separated employee from their employmentTenures / leftReason.
 */
export function getEmployeeLeftTypeLabel(
  employee:
    | {
        is_active?: boolean;
        leftDate?: string | null;
        leftReason?: string | null;
        employmentTenures?: Array<{ leaveDate?: string | null; closedBy?: string | null }> | null;
      }
    | null
    | undefined
): string | null {
  if (!employee) return null;
  const isInactiveOrLeft = employee.is_active === false || Boolean(employee.leftDate);
  if (!isInactiveOrLeft) return null;

  const tenures = Array.isArray(employee.employmentTenures) ? employee.employmentTenures : [];
  const latestClosed = [...tenures].reverse().find((t) => t && (t.leaveDate || t.closedBy));
  const closedBy = String(latestClosed?.closedBy || '').trim().toLowerCase();

  if (closedBy === 'resignation') return 'Resignation';
  if (closedBy === 'termination') return 'Termination';
  if (closedBy === 'obsconded' || closedBy === 'absconded') return 'Absconded';
  if (closedBy === 'manual') return 'Manual';
  if (closedBy) return closedBy.charAt(0).toUpperCase() + closedBy.slice(1);

  const reason = String(employee.leftReason || '').trim().toLowerCase();
  if (reason.includes('terminat')) return 'Termination';
  if (reason.includes('obscond') || reason.includes('abscond')) return 'Absconded';
  if (reason.includes('resign')) return 'Resignation';
  if (employee.leftDate) return 'Left';
  return null;
}
