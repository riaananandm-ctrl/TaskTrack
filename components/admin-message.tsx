'use client';

import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface AdminMessage {
  id: string;
  body: string;
}

/** Shows unread messages from the TaskTrack admin, one at a time, when the student opens the app. */
export function AdminMessagePopup() {
  const { user } = useAuth();
  const [queue, setQueue] = useState<AdminMessage[]>([]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    supabase
      .from('admin_messages')
      .select('id, body')
      .eq('user_id', user.id)
      .is('read_at', null)
      .order('created_at', { ascending: true })
      .limit(5)
      .then(({ data }) => {
        if (!cancelled && data) setQueue(data as AdminMessage[]);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const current = queue[0];

  const dismiss = () => {
    if (!current) return;
    void supabase.rpc('mark_admin_message_read', { p_id: current.id });
    setQueue((q) => q.slice(1));
  };

  return (
    <Dialog open={Boolean(current)} onOpenChange={(o) => !o && dismiss()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Megaphone className="h-5 w-5 text-primary" aria-hidden />
            Notification from the ADMIN!
          </DialogTitle>
          <DialogDescription className="sr-only">A message from the TaskTrack admin</DialogDescription>
        </DialogHeader>
        <p className="whitespace-pre-wrap text-base leading-relaxed">{current?.body}</p>
        <DialogFooter>
          <Button onClick={dismiss}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
