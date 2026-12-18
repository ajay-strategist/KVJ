import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../../shared/integration/supabase';
import { SearchableSelect, type SearchableOption } from '../../../shared/ui/SearchableSelect';
import { Button } from '../../../shared/ui/components';

export interface CollegeOption {
  id: string;
  code?: string;
  name: string;
  location?: string;
}

export type ExpenseClassification =
  | 'Office Expense'
  | 'Training Expense'
  | 'Marketing Expense'
  | 'Follow-up Marketing Expense';

export function isMarketingClassification(cat?: string): boolean {
  const c = (cat || '').toLowerCase();
  return c === 'marketing expense' || c === 'follow-up marketing expense' || c.includes('marketing');
}

interface CollegeSelectFieldProps {
  label?: string;
  required?: boolean;
  value: string;
  onChange: (collegeName: string, collegeObj?: CollegeOption) => void;
  placeholder?: string;
}

/**
 * Searchable College selector backed by `flwdsk_colleges` with inline
 * "+ Add New College" support for Marketing & Follow-up Marketing expenses.
 */
export function CollegeSelectField({
  label = 'College',
  required = true,
  value,
  onChange,
  placeholder = 'Select College...',
}: CollegeSelectFieldProps) {
  const [colleges, setColleges] = useState<CollegeOption[]>([]);
  const [addingNew, setAddingNew] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const loadColleges = async () => {
      try {
        const { data } = await supabase
          .from('flwdsk_colleges')
          .select('id, code, name, location')
          .is('deleted_at', null)
          .order('name', { ascending: true });
        if (active && Array.isArray(data)) {
          setColleges(data);
        }
      } catch {
        // ignore fetch errors
      }
    };
    loadColleges();
    return () => {
      active = false;
    };
  }, []);

  const options: SearchableOption[] = useMemo(() => {
    const list: SearchableOption[] = colleges.map((c) => ({
      value: c.name,
      label: c.name,
      subLabel: [c.code, c.location].filter(Boolean).join(' · ') || undefined,
    }));
    if (value && value !== 'all' && !colleges.some((c) => c.name.toLowerCase() === value.toLowerCase())) {
      list.unshift({ value, label: value, subLabel: 'Custom College' });
    }
    return list;
  }, [colleges, value]);

  const handleSaveNewCollege = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    const existing = colleges.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      onChange(existing.name, existing);
      setAddingNew(false);
      setNewName('');
      setNewLocation('');
      return;
    }

    setSaving(true);
    try {
      const codePrefix = trimmed
        .replace(/[^a-zA-Z0-9]/g, '')
        .slice(0, 6)
        .toUpperCase() || 'COL';
      const generatedCode = `${codePrefix}-${Math.floor(100 + Math.random() * 900)}`;

      const { data, error } = await supabase
        .from('flwdsk_colleges')
        .insert({
          name: trimmed,
          code: generatedCode,
          location: newLocation.trim() || null,
          is_active: true,
        })
        .select('id, code, name, location')
        .single();

      if (!error && data) {
        setColleges((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
        onChange(data.name, data);
      } else {
        const fallback: CollegeOption = { id: `local_${Date.now()}`, name: trimmed, location: newLocation.trim() || undefined };
        setColleges((prev) => [...prev, fallback].sort((a, b) => a.name.localeCompare(b.name)));
        onChange(trimmed, fallback);
      }
    } catch {
      onChange(trimmed);
    } finally {
      setSaving(false);
      setAddingNew(false);
      setNewName('');
      setNewLocation('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <label className="kvj-label" style={{ margin: 0 }}>
          {label} {required && <span style={{ color: 'var(--status-danger)' }}>*</span>}
        </label>
        <button
          type="button"
          onClick={() => setAddingNew((v) => !v)}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--brand)',
            fontSize: 11,
            fontWeight: 700,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          {addingNew ? '✕ Cancel' : '+ Add New College'}
        </button>
      </div>

      {!addingNew ? (
        <SearchableSelect
          value={value}
          options={options}
          showAllOption={false}
          onChange={(val: string) => {
            const found = colleges.find((c) => c.name === val);
            onChange(val, found);
          }}
          placeholder={placeholder}
          searchPlaceholder="Search colleges..."
        />
      ) : (
        <div
          style={{
            padding: 10,
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border)',
            background: 'var(--bg-sunken)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <input
            type="text"
            className="kvj-input"
            placeholder="New College Name *"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            style={{ width: '100%' }}
          />
          <input
            type="text"
            className="kvj-input"
            placeholder="Location / City (optional)"
            value={newLocation}
            onChange={(e) => setNewLocation(e.target.value)}
            style={{ width: '100%' }}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
            <Button type="button" size="xs" variant="secondary" onClick={() => setAddingNew(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              size="xs"
              variant="primary"
              loading={saving}
              disabled={!newName.trim()}
              onClick={handleSaveNewCollege}
            >
              Save & Select
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
