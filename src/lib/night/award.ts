import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { serverSupabase } from '@/lib/supabase/server';

// Only called on the server with a completed, signed run. Ranked RPCs award atomically in SQL.
export async function awardLocal(key:string, points:number) {
  try {
    const {data:{user}} = await (await serverSupabase()).auth.getUser();
    if (!user) return 'Guest game · Sign in before playing to earn points.';
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !secret || !(process.env.GAME_SESSION_SECRET || process.env.GEMINI_API_KEY)) return 'Leaderboard unavailable · score not saved.';
    const admin = createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
    const {error} = await admin.from('night_scores').insert({user_id:user.id,case_key:key,points});
    if (error?.code === '23505') return 'Already recorded · only your first finish counts.';
    if (error) return 'Leaderboard unavailable · score not saved.';
    return '+' + points + ' leaderboard points';
  } catch { return 'Leaderboard unavailable · score not saved.'; }
}
