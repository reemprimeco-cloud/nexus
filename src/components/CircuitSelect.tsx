import type { CircuitView } from '../hooks/useNexusData';
import { useApp } from '../state/app';
import type { FieldName } from '../types';

const MARK = { critical: '● ', warning: '◐ ', healthy: '' } as const;

export function CircuitSelect({ id, circuits, value, onChange }: { id: string; circuits: CircuitView[]; value: string; onChange: (assetId: string) => void }) {
  const { t } = useApp();
  const fields: FieldName[] = ['Wafra', 'Khafji'];
  return (
    <select id={id} className="input num" style={{ display: 'block' }} value={value} onChange={(e) => onChange(e.target.value)}>
      {fields.map((f) => (
        <optgroup key={f} label={`${t(`field.${f}`)} — ${t(`fieldKind.${f}`)}`}>
          {circuits.filter((c) => c.asset.field === f).map((c) => (
            <option key={c.asset.id} value={c.asset.id}>
              {MARK[c.status]}{c.asset.id}{c.status !== 'healthy' ? ` — ${t(`status.${c.status}`)}` : ''}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
