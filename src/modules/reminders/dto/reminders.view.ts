type AlarmRow = { id: string; time: string; label: string; days: number[]; enabled: boolean; snoozeMinutes: number; updatedAt: Date; revision: bigint; deletedAt: Date | null }

/** A deleted alarm leaves the server as its id only. */
export function alarmView({ deletedAt, updatedAt, revision: _, ...alarm }: AlarmRow) {
  if (deletedAt) return { id: alarm.id, deleted: true, updatedAt }
  return { ...alarm, updatedAt, deleted: false }
}
