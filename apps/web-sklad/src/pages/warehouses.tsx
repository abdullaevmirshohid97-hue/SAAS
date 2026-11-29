import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { Button, Card, CardContent, Input } from '@clary/ui-web';

import { api, can } from '../lib/api';
import { useWarehouses } from './lines';

export function WarehousesPage() {
  const { role } = useOutletContext<{ role?: string }>();
  const qc = useQueryClient();
  const list = useWarehouses();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');

  const create = useMutation({
    mutationFn: () =>
      api.createWarehouse({
        code: code.trim(),
        name: name.trim(),
        address: address.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success('Ombor qo‘shildi');
      setCode('');
      setName('');
      setAddress('');
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Omborlar</h1>
      {can(role, 'warehouse_admin') && (
        <Card>
          <CardContent className="flex flex-wrap gap-2 p-4">
            <Input
              placeholder="Kod (MAIN)"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-32"
            />
            <Input
              placeholder="Nomi *"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-56"
            />
            <Input
              placeholder="Manzil"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="min-w-48 flex-1"
            />
            <Button disabled={!code || !name || create.isPending} onClick={() => create.mutate()}>
              Qo‘shish
            </Button>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardContent className="divide-y p-0">
          {(list.data ?? []).length === 0 ? (
            <p className="text-muted-foreground p-4 text-sm">Hali ombor yo‘q.</p>
          ) : (
            list.data!.map((w) => (
              <div key={w.id} className="flex justify-between px-4 py-2 text-sm">
                <span className="font-medium">{w.name}</span>
                <span className="text-muted-foreground">
                  {w.code}
                  {w.address ? ` · ${w.address}` : ''}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
