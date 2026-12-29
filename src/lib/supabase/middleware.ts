import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isSupabaseConfigured } from "./env";

const PUBLIC_AUTH_ROUTES = new Set(["/login", "/signup"]);

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  if (!isSupabaseConfigured()) {
    return response;
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: Array<{
          name: string;
          value: string;
          options?: CookieOptions;
        }>
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname.startsWith("/api/");
  const isAuthPage = PUBLIC_AUTH_ROUTES.has(pathname);
  const isBannedPage = pathname === "/banned";

  if (!user) {
    if (!isAuthPage && !isApiRoute && !isBannedPage) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  // Enforce ban status on server for every authenticated request
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_banned, theme_preference")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.theme_preference) {
    response.cookies.set("ledger_theme", profile.theme_preference, {
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
      sameSite: "lax",
    });
  }

  if (profile?.is_banned) {
    await supabase.auth.signOut();
    if (isApiRoute) {
      return NextResponse.json(
        { error: "Your account is banned and your session has been terminated." },
        { status: 403 }
      );
    }
    if (!isBannedPage) {
      const bannedUrl = request.nextUrl.clone();
      bannedUrl.pathname = "/banned";
      return NextResponse.redirect(bannedUrl);
    }
    return response;
  }

  if (isAuthPage || isBannedPage) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    return NextResponse.redirect(homeUrl);
  }

  if (pathname.startsWith("/admin") && profile?.role !== "admin") {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = "/";
    return NextResponse.redirect(homeUrl);
  }

  return response;
}
