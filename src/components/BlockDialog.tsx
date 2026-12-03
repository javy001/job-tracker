import React from 'react';
import dayjs from 'dayjs';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DatePicker } from './DatePicker';
import { TimePicker } from './TimePicker';
import { Field } from './Field';
import { useDeleteBlock, useSaveBlock, type BusyBlock } from '../hooks/useBlocks';

interface Props {
  // The block to edit; absent when adding a new one
  block?: BusyBlock;
  // Where a new block starts: YYYY-MM-DD and HH:mm
  initial?: { date: string; time: string };
  onClose: () => void;
}

// Add, change or remove a busy block (in this browser's time zone)
export function BlockDialog({ block, initial, onClose }: Props) {
  const save = useSaveBlock();
  const remove = useDeleteBlock();

  const start = block ? dayjs(block.starts_at) : dayjs(`${initial?.date ?? dayjs().format('YYYY-MM-DD')}T${initial?.time ?? '09:00'}`);
  const end = block ? dayjs(block.ends_at) : start.add(1, 'hour');
  const [title, setTitle] = React.useState(block?.title ?? '');
  const [date, setDate] = React.useState(start.startOf('day'));
  const [startTime, setStartTime] = React.useState<string | null>(start.format('HH:mm'));
  // A block ending at midnight shows as 23:59 so it stays on its start day
  const [endTime, setEndTime] = React.useState<string | null>(
    end.isSame(start, 'day') ? end.format('HH:mm') : '23:59',
  );
  const [error, setError] = React.useState<string>();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startTime || !endTime) return setError('Pick a start and end time');
    const day = date.format('YYYY-MM-DD');
    const s = dayjs(`${day}T${startTime}`);
    let en = dayjs(`${day}T${endTime}`);
    if (endTime === '23:59') en = s.endOf('day').add(1, 'ms');
    if (!en.isAfter(s)) return setError('The end has to be after the start');
    setError(undefined);
    save.mutate(
      { id: block?.id, title: title.trim(), starts_at: s.toISOString(), ends_at: en.toISOString() },
      { onSuccess: onClose },
    );
  };

  const deleteBlock = () => {
    if (!block || !confirm('Delete this block? The time opens up again on your shared page.')) return;
    remove.mutate(block.id, { onSuccess: onClose });
  };

  const failure = error ?? save.error?.message ?? remove.error?.message;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{block ? 'Edit busy block' : 'Block time'}</DialogTitle>
            <DialogDescription>
              Shows on your calendar and takes the time off your shared availability page.
            </DialogDescription>
          </DialogHeader>
          <Field label="Label (only you see it)" htmlFor="block-title">
            <Input
              id="block-title"
              value={title}
              placeholder="Busy"
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="Date" htmlFor="block-date">
            <DatePicker id="block-date" value={date} onChange={setDate} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start" htmlFor="block-start">
              <TimePicker id="block-start" value={startTime} onChange={setStartTime} />
            </Field>
            <Field label="End" htmlFor="block-end">
              <TimePicker id="block-end" value={endTime} onChange={setEndTime} />
            </Field>
          </div>
          {failure && <p className="text-sm text-destructive">{failure}</p>}
          <DialogFooter className="gap-2 sm:justify-between">
            {block ? (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                onClick={deleteBlock}
                disabled={remove.isPending}
              >
                <Trash2 /> Delete
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {block ? 'Save' : 'Block time'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
