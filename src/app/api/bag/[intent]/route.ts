import { entries, saveEntries } from '@/lib/commerce';
import { getProduct } from '@/lib/storefront';
import { orderingOpen } from '@/lib/sales';
import { requireOrigin, field, integer, limitedForm, reply, failure, FormError } from '@/lib/http';
import { cookies } from 'next/headers';
import { checkoutCookie } from '@/lib/checkout-proof';
export async function POST(req: Request, { params }: { params: Promise<{ intent: string }> }) {
  try {
    requireOrigin(req);
    const { intent } = await params;
    if (!['add','update','remove'].includes(intent)) throw new FormError('Unknown action.',404);
    if (intent !== 'remove' && !(await orderingOpen())) throw new FormError('Ordering is closed.',409);
    const form = await limitedForm(req, 5000);
    const list = await entries();
    if (intent === 'add') {
      const p = await getProduct(field(form,'handle',120));
      const pack = field(form,'variant',36);
      const quantity = integer(form,'quantity',1,10);
      const v = p?.variants.find((x) => x.id === pack);
      const existing = list.find((x) => x.pack === pack);
      if (!v || !v.available || (existing?.quantity || 0)+quantity > (v.quantity || 0))
        throw new FormError('This pack has sold out or the requested quantity is unavailable.',409);
      if (existing) existing.quantity += quantity;
      else { if (list.length >= 20) throw new FormError('Please make a smaller order.'); list.push({pack,quantity}); }
    } else {
      const pack = field(form,'line',36);
      const index = list.findIndex((x) => x.pack === pack);
      if (index < 0) throw new FormError('This pack is no longer in your bag.',409);
      if (intent === 'remove') list.splice(index,1);
      else list[index].quantity=integer(form,'quantity',1,10);
    }
    if(intent !== 'remove' && list.reduce((sum,item)=>sum+item.quantity,0)>10)throw new FormError('Limit each postal order to 10 packs.',409);
    await saveEntries(list);
    // A deliberate new bag edit starts a new checkout; an old completed attempt
    // must not redirect a repeat customer back to their previous order.
    (await cookies()).delete(checkoutCookie);
    return reply(req,{next:'/cart',message:'Your bag has been updated.'});
  } catch (e) { return failure(req,e,'/cart'); }
}
