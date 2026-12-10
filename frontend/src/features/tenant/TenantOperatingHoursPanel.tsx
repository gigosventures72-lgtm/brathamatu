import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type FormEvent } from 'react'
import { Alert, Button, Card } from '../../components/ui'
import { ApiError } from '../../lib/api/client'
import {
  fetchTenantOperatingHours,
  updateTenantOperatingHours,
  type OperatingHoursDay,
  type TenantOperatingHours,
} from '../../lib/api/tenant-settings'

interface TenantOperatingHoursPanelProps {
  tenantId: string
  canUpdate: boolean
}

const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const
const DAY_LABELS: Record<(typeof DAY_ORDER)[number], string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
}

type DaysState = Record<(typeof DAY_ORDER)[number], OperatingHoursDay>

function daysFrom(settings: TenantOperatingHours | undefined): DaysState {
  const fallback = { open: '08:00', close: '17:00', closed: false }
  return Object.fromEntries(
    DAY_ORDER.map((key) => [key, settings?.days[key] ?? fallback]),
  ) as DaysState
}

export function TenantOperatingHoursPanel({
  tenantId,
  canUpdate,
}: TenantOperatingHoursPanelProps) {
  const queryClient = useQueryClient()
  const queryKey = ['tenants', tenantId, 'settings', 'operating-hours']
  const settings = useQuery({
    queryKey,
    queryFn: () => fetchTenantOperatingHours(tenantId),
    retry: false,
  })
  const [enabled, setEnabled] = useState(false)
  const [days, setDays] = useState<DaysState>(() => daysFrom(undefined))
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!settings.data) return
    setEnabled(settings.data.enabled)
    setDays(daysFrom(settings.data))
  }, [settings.data])

  const save = useMutation({
    mutationFn: () => updateTenantOperatingHours(tenantId, { enabled, days }),
    onSuccess: (result) => {
      queryClient.setQueryData(queryKey, result)
      setError(null)
      setSaved(true)
    },
    onError: (cause) => {
      setSaved(false)
      setError(
        cause instanceof ApiError ? cause.message : 'Could not save operating hours.',
      )
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setSaved(false)
    save.mutate()
  }

  function updateDay(key: (typeof DAY_ORDER)[number], patch: Partial<OperatingHoursDay>) {
    setDays((current) => ({ ...current, [key]: { ...current[key], ...patch } }))
  }

  const status = settings.data?.status
  const allClosed = DAY_ORDER.every((key) => days[key].closed)

  return (
    <Card title="POS operating hours">
      <div className="space-y-4">
        <Alert kind="info">
          When enabled, the POS terminal, shift opening, sales and returns are blocked outside the
          hours below. Cashiers see a closed notice and owners and managers get a notification when
          someone tries to sell outside hours. Hours follow the organisation timezone (
          {settings.data?.timezone ?? 'loading…'}).
        </Alert>
        {settings.isError && (
          <Alert kind="error">Operating hours could not be loaded.</Alert>
        )}
        {error && <Alert kind="error">{error}</Alert>}
        {saved && <Alert kind="success">Operating hours saved.</Alert>}
        {status?.enabled && (
          <p className="text-sm font-medium text-gray-800" role="status">
            {status.open ? 'POS is open now.' : 'POS is closed now.'} {status.message}
          </p>
        )}
        <form className="space-y-4" onSubmit={submit}>
          <fieldset disabled={!canUpdate || settings.isLoading} className="space-y-4">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-800">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300"
                checked={enabled}
                onChange={(event) => setEnabled(event.target.checked)}
              />
              Enforce operating hours on the POS
            </label>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="pb-2 pr-3 font-medium">Day</th>
                    <th className="pb-2 pr-3 font-medium">Opens</th>
                    <th className="pb-2 pr-3 font-medium">Closes</th>
                    <th className="pb-2 font-medium">Closed</th>
                  </tr>
                </thead>
                <tbody>
                  {DAY_ORDER.map((key) => {
                    const day = days[key]
                    return (
                      <tr key={key} className="border-t border-gray-100">
                        <td className="py-2 pr-3 font-medium text-gray-800">
                          {DAY_LABELS[key]}
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            type="time"
                            aria-label={`${DAY_LABELS[key]} opens`}
                            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm disabled:bg-gray-100"
                            value={day.open}
                            disabled={day.closed}
                            onChange={(event) =>
                              updateDay(key, { open: event.target.value })
                            }
                          />
                        </td>
                        <td className="py-2 pr-3">
                          <input
                            type="time"
                            aria-label={`${DAY_LABELS[key]} closes`}
                            className="rounded-lg border border-gray-300 px-2 py-1.5 text-sm disabled:bg-gray-100"
                            value={day.close}
                            disabled={day.closed}
                            onChange={(event) =>
                              updateDay(key, { close: event.target.value })
                            }
                          />
                        </td>
                        <td className="py-2">
                          <input
                            type="checkbox"
                            aria-label={`${DAY_LABELS[key]} closed`}
                            className="h-4 w-4 rounded border-gray-300"
                            checked={day.closed}
                            onChange={(event) =>
                              updateDay(key, { closed: event.target.checked })
                            }
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-gray-500">
              A closing time earlier than the opening time means the shift runs past midnight
              (e.g. 18:00–02:00). Closed days block all POS activity.
            </p>
            {enabled && allClosed && (
              <Alert kind="warning">
                Every day is marked closed — enable at least one trading day or turn enforcement off.
              </Alert>
            )}
            <div className="flex justify-end">
              <Button type="submit" loading={save.isPending} disabled={!canUpdate}>
                Save operating hours
              </Button>
            </div>
          </fieldset>
        </form>
      </div>
    </Card>
  )
}
