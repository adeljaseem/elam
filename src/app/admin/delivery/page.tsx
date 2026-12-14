import { AdminTop, needAdmin } from '@/components/admin-tools';
import { ActionForm, Submit } from '@/components/action-form';
import { eventDb } from '@/lib/supabase';
import { rupees } from '@/lib/catalog';

export default async function Delivery() {
  await needAdmin();
  const db = eventDb();
  const [regionResult, pinResult, zoneResult] = await Promise.all([
    db.from('elam_delivery_regions').select('*').eq('state_code', 'KL').single(),
    db.from('elam_kerala_pins').select('pin', { count: 'exact', head: true }),
    db.from('elam_delivery_zones').select('*').order('pin'),
  ]);
  if (regionResult.error || pinResult.error || zoneResult.error || !Number.isInteger(regionResult.data?.max_weight_grams))
    throw Error('Could not load delivery settings. Check the Supabase connection and apply migration 007_weights_and_catalogue.sql for version 2.2.0.');
  const region = regionResult.data;
  const zones = zoneResult.data || [];
  return <><AdminTop title="Postal delivery" tab="delivery" />
    <section className="admin-card stack">
      <h2>Across Kerala</h2>
      <p className="help">One rate covers listed Kerala PINs. You do not have to paste a PIN list into every product. Checkout still asks for a PIN because India Post uses it for the postal address. The included directory has {pinResult.count || 0} codes; check current service for your actual parcel before opening delivery.</p>
      <p><strong>{region.enabled ? 'Open' : 'Paused'}</strong>{region.enabled && <> · {rupees(String(region.postage_paise / 100))} postage per order</>} · Up to {region.max_weight_grams / 1000} kg packed weight</p>
      <ActionForm action="/api/pantry/admin/kerala-rate" className="stack">
        <label className="field">Flat Kerala postage per order ₹<input name="postage" type="number" min="0" step="0.01" required defaultValue={(region.postage_paise / 100).toFixed(2)} /></label>
        <label className="field">Maximum packed order weight (kg)<input name="max_weight_kg" type="number" min="0.001" max="10" step="0.001" required defaultValue={region.max_weight_grams / 1000} /></label>
        <p className="help">This includes the pickle, containers and packaging for the whole order. For a 5 kg size, allow more than 5 kg here; for example, a pack weighing 5.5 kg needs a limit of at least 5.5 kg. The maximum supported limit is 10 kg, with up to 10 packs per order. Review both the flat rate and any PIN-specific rates for the weight you allow.</p>
        <label className="check-label"><input name="verified" type="checkbox" required /> I checked that India Post accepts our packed jars and this rate covers our parcel weight limit.</label>
        <Submit>{region.enabled ? 'Update Kerala postage' : 'Open Kerala delivery'}</Submit>
      </ActionForm>
      {region.enabled && <ActionForm action="/api/pantry/admin/close-kerala"><Submit className="button outline">Pause Kerala delivery</Submit></ActionForm>}
    </section>
    <section className="admin-card stack">
      <h2>PIN exceptions</h2>
      <p className="help">Use these only if a listed PIN cannot receive your parcel, needs different postage, or a new Kerala PIN is missing. Postal routes and rates can change; this list is a snapshot, not live India Post serviceability.</p>
      <details className="edit-fold"><summary>Close one PIN</summary>
        <ActionForm action="/api/pantry/admin/block-kerala-pin" className="stack"><label className="field">Kerala PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><Submit>Close this PIN</Submit></ActionForm>
      </details>
      <details className="edit-fold"><summary>Set different postage or reopen a PIN</summary>
        <ActionForm action="/api/pantry/admin/delivery" className="stack"><label className="field">Kerala PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><label className="field">Postage for this PIN ₹<input name="postage" type="number" min="0" step="0.01" required /></label><label className="check-label"><input name="verified" type="checkbox" required /> I verified this Kerala PIN, service and postage.</label><Submit>Save PIN postage</Submit></ActionForm>
      </details>
      <details className="edit-fold"><summary>Add a missing Kerala PIN to the directory</summary>
        <ActionForm action="/api/pantry/admin/add-kerala-pin" className="stack"><label className="field">Kerala PIN<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><label className="check-label"><input name="verified" type="checkbox" required /> I checked that India Post lists this PIN in Kerala.</label><Submit>Add verified PIN</Submit></ActionForm>
      </details>
      <details className="edit-fold"><summary>Remove an incorrect PIN from the directory</summary>
        <ActionForm action="/api/pantry/admin/remove-kerala-pin" className="stack"><label className="field">PIN to remove<input name="pin" inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} required /></label><label className="check-label"><input name="confirmed" type="checkbox" required /> Remove this PIN from the directory and stop new deliveries to it.</label><Submit>Delete PIN</Submit></ActionForm>
      </details>
      {zones.length > 0 && <ul className="order-list">{zones.map(z => <li key={z.pin}><div className="stack"><span><strong>{z.pin}</strong> · {z.enabled ? rupees(String(z.postage_paise / 100)) : 'Closed'}</span>{z.enabled && <ActionForm action="/api/pantry/admin/remove-delivery"><input type="hidden" name="pin" value={z.pin} /><Submit className="text-button">Close PIN</Submit></ActionForm>}<details className="edit-fold"><summary>Delete this PIN exception</summary><ActionForm action="/api/pantry/admin/delete-delivery" className="stack"><input type="hidden" name="pin" value={z.pin} /><p className="help">This removes the special rate or closure. If the PIN is in the Kerala directory, it will use the normal Kerala rate and delivery status.</p><label className="check-label"><input name="confirmed" type="checkbox" required /> Use the normal Kerala rules for this PIN.</label><Submit className="button outline">Delete exception</Submit></ActionForm></details></div></li>)}</ul>}
    </section></>;
}
