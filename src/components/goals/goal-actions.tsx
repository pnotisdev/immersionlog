"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Copy, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteGoal, type GoalInput } from "@/actions/goals";
import { useT } from "@/lib/i18n/client";
import { GOAL_TEMPLATES, computeGoalPreset, renewedDateRange, type GoalTemplate } from "@/lib/goal-helpers";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { GoalForm } from "./goal-form";

export function NewGoalButton() {
  const tr = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus /> {tr("New goal")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("New goal")}</DialogTitle>
          </DialogHeader>
          {open && <GoalForm onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function StarterGoalCards() {
  const tr = useT();
  const [selected, setSelected] = useState<GoalTemplate | null>(null);
  const initial: Partial<GoalInput> | undefined = selected
    ? (() => {
        const [startDate, endDate] = computeGoalPreset(selected.preset);
        return {
          title: selected.title,
          metric: selected.metric,
          mediaType: selected.mediaType,
          target: selected.target,
          startDate,
          endDate,
        };
      })()
    : undefined;

  return (
    <>
      <div className="grid gap-2.5 text-left sm:grid-cols-2">
        {GOAL_TEMPLATES.slice(0, 4).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSelected(t)}
            className="group rounded-lg border border-border bg-surface px-4 py-3 text-left transition-colors hover:border-foreground/30"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground group-hover:underline">{t.label}</span>
              <Plus className="size-4 shrink-0 text-muted-foreground" />
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{t.hint}</p>
          </button>
        ))}
      </div>

      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("New goal")}</DialogTitle>
          </DialogHeader>
          {selected && <GoalForm initial={initial} showTemplates={false} onDone={() => setSelected(null)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function GoalMenu({ goalId, initial }: { goalId: string; initial: GoalInput }) {
  const tr = useT();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  function confirmRemove() {
    startTransition(async () => {
      const res = await deleteGoal(goalId);
      if (!res.ok) {
        toast.error(tr(res.error));
        return;
      }
      toast.success(tr("Goal deleted"));
      setConfirmDelete(false);
      router.refresh();
    });
  }

  const [dupStart, dupEnd] = renewedDateRange(initial.startDate, initial.endDate);

  return (
    <>
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tr("Edit goal")}
          title={tr("Edit goal")}
          onClick={() => setEditing(true)}
        >
          <Pencil />
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={tr("More goal actions")} />}>
            <MoreHorizontal />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setEditing(true)}>
              <Pencil />
              {tr("Edit")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setDuplicating(true)}>
              <Copy />
              {tr("Duplicate")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)} disabled={pending}>
              <Trash2 />
              {tr("Delete")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Edit goal")}</DialogTitle>
          </DialogHeader>
          {editing && (
            <GoalForm
              goalId={goalId}
              initial={initial}
              onDone={() => setEditing(false)}
              onRequestDelete={() => {
                setEditing(false);
                setConfirmDelete(true);
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={duplicating} onOpenChange={setDuplicating}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Duplicate goal")}</DialogTitle>
          </DialogHeader>
          {duplicating && (
            <GoalForm
              initial={{
                ...initial,
                startDate: dupStart,
                endDate: dupEnd,
              }}
              showTemplates={false}
              onDone={() => setDuplicating(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr("Delete goal?")}</DialogTitle>
            <DialogDescription>
              {tr("“{title}” will be removed. Your logged immersion sessions won't be touched.", { title: initial.title })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setConfirmDelete(false)} disabled={pending}>
              {tr("Cancel")}
            </Button>
            <Button type="button" variant="destructive" onClick={confirmRemove} disabled={pending}>
              {pending ? tr("Deleting…") : tr("Delete goal")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
