import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { run, useDB } from '../store';
import { Empty, Field, ImageInput, Modal, NumInput, Pic } from '../ui';
import { getItem, produce, productionPlan, recipeCost, unitOptions } from '../domain/inventory';
import { parseNum, qty, uid } from '../domain/util';
import type { Recipe } from '../domain/types';

const money4 = (n: number) => `$ ${n.toFixed(n < 0.1 ? 4 : 2)}`;

function RecipeForm({ recipe, onClose }: { recipe?: Recipe; onClose: () => void }) {
  const db = useDB();
  const [f, setF] = useState({
    name: recipe?.name ?? '', image: recipe?.image ?? '', description: recipe?.description ?? '', notes: recipe?.notes ?? '',
    yieldQty: String(recipe?.yieldQty ?? ''), yieldUnit: recipe?.yieldUnit ?? 'g' as Recipe['yieldUnit'], portionQty: String(recipe?.portionQty ?? ''),
  });
  const [ings, setIngs] = useState(recipe?.ingredients.map(i => ({ ...i, qty: String(i.qty) })) ?? [{ itemId: '', qty: '', unitId: 'base' }]);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const setIng = (i: number, p: Partial<(typeof ings)[0]>) => setIngs(ings.map((x, j) => j === i ? { ...x, ...p } : x));
  const parsed = ings.filter(i => i.itemId).map(i => ({ ...i, qty: parseNum(i.qty) || 0 }));
  const cost = recipeCost(db, { ingredients: parsed, yieldQty: parseNum(f.yieldQty) || 0, portionQty: parseNum(f.portionQty) || 0 });
  const save = () => {
    if (run(d => {
      const yieldQty = parseNum(f.yieldQty), portionQty = parseNum(f.portionQty);
      if (!f.name.trim()) throw new Error('Ponle nombre a la receta.');
      if (!(yieldQty > 0 && portionQty > 0)) throw new Error('Indica el rendimiento y la cantidad por porción.');
      const ingredients = ings.map(i => ({ ...i, qty: parseNum(i.qty) }));
      if (!ingredients.length || ingredients.some(i => !i.itemId || !(i.qty > 0))) throw new Error('Completa todos los ingredientes.');
      const old = d.recipes.find(r => r.id === recipe?.id);
      const data = { ...f, name: f.name.trim(), yieldQty, portionQty, ingredients };
      const unit = f.yieldUnit === 'porciones' ? 'und' : f.yieldUnit;
      if (old) {
        const out = getItem(d, old.outputItemId);
        if (out.baseUnit !== unit) throw new Error('No se puede cambiar la unidad del rendimiento. Crea otra receta.');
        if (ingredients.some(i => i.itemId === out.id)) throw new Error('Una receta no puede usarse a sí misma.');
        out.name = data.name; out.image = data.image;
        Object.assign(old, data);
      } else {
        if (d.items.some(i => i.name.toLowerCase() === data.name.toLowerCase())) throw new Error('Ya hay un artículo de inventario con ese nombre.');
        const outputItemId = uid();
        d.items.push({ id: outputItemId, name: data.name, image: data.image, category: 'Preparaciones', kind: 'preparation', baseUnit: unit, stock: 0, avgCost: 0, minStock: 0, active: true, presentations: [] });
        d.recipes.push({ ...data, id: uid(), outputItemId, active: true });
      }
    }, 'Receta guardada')) onClose();
  };
  return (
    <Modal title={recipe ? 'Editar receta' : 'Nueva receta'} onClose={onClose} wide>
      <Field label="Nombre"><input value={f.name} onChange={e => set({ name: e.target.value })} /></Field>
      <Field label="Descripción"><input value={f.description} onChange={e => set({ description: e.target.value })} /></Field>
      <h3>Ingredientes para un lote</h3>
      {ings.map((g, i) => {
        const item = db.items.find(x => x.id === g.itemId);
        return (
          <div className="line-row three" key={i}>
            <Field label="Ingrediente"><select value={g.itemId} onChange={e => setIng(i, { itemId: e.target.value, unitId: 'base' })}><option value="">Elegir...</option>{db.items.filter(x => x.active && x.id !== recipe?.outputItemId).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="Cantidad"><NumInput value={g.qty} onChange={v => setIng(i, { qty: v })} /></Field>
            <Field label="Unidad"><select value={g.unitId} onChange={e => setIng(i, { unitId: e.target.value })}>{item ? unitOptions(item).map(u => <option key={u.id} value={u.id}>{u.name}</option>) : <option value="base">—</option>}</select></Field>
            <button className="icon-btn" aria-label="Quitar" onClick={() => setIngs(ings.filter((_, j) => j !== i))}><Trash2 /></button>
          </div>
        );
      })}
      <button className="btn ghost" onClick={() => setIngs([...ings, { itemId: '', qty: '', unitId: 'base' }])}><Plus size={18} /> Ingrediente</button>
      <div className="form-grid">
        <Field label="Rendimiento total"><NumInput value={f.yieldQty} onChange={v => set({ yieldQty: v })} /></Field>
        <Field label="Unidad"><select value={f.yieldUnit} disabled={!!recipe} onChange={e => set({ yieldUnit: e.target.value as Recipe['yieldUnit'] })}><option value="g">gramos</option><option value="ml">mililitros</option><option value="porciones">porciones</option></select></Field>
        <Field label="Cantidad por porción"><NumInput value={f.portionQty} onChange={v => set({ portionQty: v })} /></Field>
      </div>
      <p className="note">Costo del lote: <b>{money4(cost.total)}</b> · por porción: <b>{money4(cost.perPortion)}</b></p>
      <Field label="Observaciones"><textarea value={f.notes} onChange={e => set({ notes: e.target.value })} /></Field>
      <ImageInput label="Imagen (opcional)" value={f.image} onChange={v => set({ image: v })} max={400} />
      <button className="btn primary big block" onClick={save}>Guardar receta</button>
    </Modal>
  );
}

function ProduceModal({ recipe, onClose }: { recipe: Recipe; onClose: () => void }) {
  const db = useDB();
  const [opId] = useState(uid);
  const [batches, setBatches] = useState('1');
  const [override, setOverride] = useState(false);
  const n = parseNum(batches) || 0;
  const plan = productionPlan(db, recipe, n);
  const missing = plan.some(p => p.missing > 0);
  return (
    <Modal title={`Preparar: ${recipe.name}`} onClose={onClose}>
      <Field label="¿Cuántos lotes?"><NumInput value={batches} onChange={setBatches} /></Field>
      {plan.map(p => <div className="row" key={p.item.id}><span>{p.item.name}<small>Disponible: {qty(p.available, p.item.baseUnit)}</small></span><span className={`badge ${p.missing ? 'out' : 'ok'}`}>{qty(p.needed, p.item.baseUnit)}{p.missing > 0 && ` · faltan ${qty(p.missing)}`}</span></div>)}
      <p className="note">Vas a obtener <b>{qty(recipe.yieldQty * n, recipe.yieldUnit)}</b></p>
      {missing && <p className="warn">¡Ups! Parece que este ingrediente se está acabando.</p>}
      {missing && db.settings.allowStockOverride && <label className="check"><input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} /> Ajuste administrativo: producir igual y registrar el faltante</label>}
      <button className="btn primary big block" disabled={!(n > 0) || (missing && !override)} onClick={() => { if (run((d, c) => produce(d, c, opId, recipe.id, n, override), '¡Preparación lista! 👩‍🍳')) onClose(); }}>Confirmar producción</button>
    </Modal>
  );
}

export default function Recetas() {
  const db = useDB();
  const [form, setForm] = useState<{ recipe?: Recipe } | null>(null);
  const [making, setMaking] = useState<Recipe | null>(null);
  return (
    <>
      <header className="page-head"><h1>Recetas y preparaciones</h1><button className="btn primary" onClick={() => setForm({})}>+ Receta</button></header>
      {!db.recipes.length && <Empty icon="👩‍🍳" title="Todavía no hay recetas" text="Crea tu salsa de ajo, pico de gallo o mezcla de la casa." />}
      <div className="grid cards">
        {db.recipes.map(r => {
          const c = recipeCost(db, r);
          const out = getItem(db, r.outputItemId);
          return (
            <article className="card" key={r.id}>
              <Pic src={r.image} name={r.name} emoji="🥗" />
              <h2>{r.name}</h2><p>{r.description}</p>
              <div className="row"><span>Disponible</span><b>{qty(out.stock, out.baseUnit)}</b></div>
              <div className="row"><span>Rinde por lote</span><b>{qty(r.yieldQty, r.yieldUnit)}</b></div>
              <div className="row"><span>Costo lote / porción</span><b>{money4(c.total)} / {money4(c.perPortion)}</b></div>
              {r.notes && <small>{r.notes}</small>}
              <div className="actions"><button className="btn yellow" onClick={() => setMaking(r)}>Preparar</button><button className="btn ghost" onClick={() => setForm({ recipe: r })}>Editar</button></div>
            </article>
          );
        })}
      </div>
      {form && <RecipeForm recipe={form.recipe} onClose={() => setForm(null)} />}
      {making && <ProduceModal recipe={making} onClose={() => setMaking(null)} />}
    </>
  );
}
