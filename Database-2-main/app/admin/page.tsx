import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";

const cases = [
  ["C-204", "Rahman Family", "M. Ali", "A. Khan", "Open", "2025-01-26", "2025-02-10"],
  ["C-205", "Al-Farooq Family", "S. Ahmed", "A. Khan", "Closed", "2025-02-01", "2025-02-11"],
  ["C-190", "Nguyen Family", "R. Chen", "S. Patel", "Closed", "2024-12-10", "2025-01-15"],
];

const volunteers = [
  ["Sarah Ahmed", "Yes", "2", "18", "Cornerstone Companion", "Bridge Builder (2 more cases)"],
  ["Omar Hassan", "Yes", "3", "30", "Cornerstone, Bridge", "Beacon of Hope (0 more cases)"],
];

const payouts = [
  ["Omar Hassan", "Beacon of Hope", "2025-03-12", "$75", "Pending"],
  ["Sarah Ahmed", "Bridge Builder", "2025-02-28", "$50", "Paid"],
];

const quickActions = [
  {
    title: "Add new volunteer",
    description: "Create a volunteer account and link them to a senior caseworker.",
    cta: "Add Volunteer",
  },
  {
    title: "Mark training as complete",
    description:
      "Update volunteers who have completed the 3-day training so they can receive case assignments.",
    cta: "Update Training",
  },
  {
    title: "Review closure recommendations",
    description:
      "See a queue of cases where volunteers have recommended closure and are waiting for senior caseworker review.",
    cta: "Review Cases",
  },
];

function getNextBadgeText(
  closedCount: number,
  badges: { name: string | null; closed_cases_required: number | null }[] | null
): string {
  if (!badges || badges.length === 0) return "—";
  const sorted = [...badges].sort(
    (a, b) => (a.closed_cases_required ?? 0) - (b.closed_cases_required ?? 0)
  );
  const next = sorted.find((b) => (b.closed_cases_required ?? 0) > closedCount);
  if (!next) return "All badges earned";
  const remaining = (next.closed_cases_required ?? 0) - closedCount;
  return `${next.name ?? "Next badge"} (${remaining} more cases)`;
}

export default async function AdminDashboardPage() {
  const supabase = createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: currentUser } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (currentUser?.role !== "Admin") {
    redirect("/volunteer");
  }

  const { data: caseRows, error: casesError } = await supabase
    .from("cases")
    .select(
      `id, title, status, start_date, end_date, created_at,
       volunteer:volunteer_id ( first_name, last_name ),
       caseworker:caseworker_id ( first_name, last_name )`
    )
    .order("created_at", { ascending: false });

  if (casesError) {
    console.error("Error loading cases", casesError);
  }

  const { data: volunteerBadgeRows, error: volunteerBadgesError } = await supabase
    .from("volunteer_badges")
    .select(
      `id, award_date, award_sent,
       volunteer:volunteer_id ( id, first_name, last_name ),
       badge:badge_id ( name, reward_amount, closed_cases_required )`
    )
    .order("award_date", { ascending: false });

  if (volunteerBadgesError) {
    console.error("Error loading volunteer badges", volunteerBadgesError);
  }

  const { data: volunteerUsers, error: usersError } = await supabase
    .from("users")
    .select("id, first_name, last_name, role, created_at")
    .eq("role", "Volunteer");

  if (usersError) {
    console.error("Error loading users", usersError);
  }

  const { data: trainings, error: trainingsError } = await supabase
    .from("volunteer_trainings")
    .select("volunteer_id, completed_date");

  if (trainingsError) {
    console.error("Error loading trainings", trainingsError);
  }

  const { data: badges, error: badgesError } = await supabase
    .from("badges")
    .select("name, closed_cases_required, reward_amount");

  if (badgesError) {
    console.error("Error loading badges", badgesError);
  }

  const cases = (caseRows ?? []).map((c) => {
    const caseIdShort = (c.id as string | null)?.slice(0, 8).toUpperCase() ?? "—";
    const volunteerName = c.volunteer
      ? `${(c.volunteer as any).first_name} ${(c.volunteer as any).last_name}`
      : "—";
    const caseworkerName = c.caseworker
      ? `${(c.caseworker as any).first_name} ${(c.caseworker as any).last_name}`
      : "—";

    return [
      caseIdShort,
      (c.title as string | null) ?? "Untitled case",
      volunteerName,
      caseworkerName,
      (c.status as string | null) ?? "—",
      (c.start_date as string | null) ?? "—",
      (c.end_date as string | null) ?? "—",
    ];
  });

  const payouts = (volunteerBadgeRows ?? []).map((vb) => {
    const volunteer = vb.volunteer as any | null;
    const badge = vb.badge as any | null;

    const volunteerName = volunteer
      ? `${volunteer.first_name} ${volunteer.last_name}`
      : "Unknown";

    const rewardAmount = badge?.reward_amount != null ? `$${badge.reward_amount}` : "—";

    return [
      volunteerName,
      (badge?.name as string | null) ?? "Badge",
      (vb.award_date as string | null) ?? "—",
      rewardAmount,
      vb.award_sent ? "Paid" : "Pending",
    ];
  });

  const caseStats = new Map<string, { active: number; closed: number }>();
  for (const c of caseRows ?? []) {
    const volunteer = (c.volunteer as any | null) ?? null;
    if (!volunteer?.id) continue;
    const key = volunteer.id as string;
    const current = caseStats.get(key) ?? { active: 0, closed: 0 };
    if (c.status === "Closed") {
      current.closed += 1;
    } else if (c.status === "Open") {
      current.active += 1;
    }
    caseStats.set(key, current);
  }

  const trainingComplete = new Set<string>();
  for (const t of trainings ?? []) {
    if (t.completed_date && t.volunteer_id) {
      trainingComplete.add(t.volunteer_id as string);
    }
  }

  const badgesByVolunteer = new Map<string, string[]>();
  for (const vb of volunteerBadgeRows ?? []) {
    const volunteer = vb.volunteer as any | null;
    const badge = vb.badge as any | null;
    if (!volunteer?.id || !badge?.name) continue;
    const list = badgesByVolunteer.get(volunteer.id as string) ?? [];
    list.push(badge.name as string);
    badgesByVolunteer.set(volunteer.id as string, list);
  }

  const volunteers = (volunteerUsers ?? []).map((v) => {
    const id = v.id as string;
    const stats = caseStats.get(id) ?? { active: 0, closed: 0 };
    const badgeNames = badgesByVolunteer.get(id) ?? [];
    const trainingDone = trainingComplete.has(id) ? "Yes" : "No";

    const nextBadge = getNextBadgeText(stats.closed, badges ?? []);

    return [
      `${v.first_name} ${v.last_name}`,
      trainingDone,
      String(stats.active),
      String(stats.closed),
      badgeNames.length ? badgeNames.join(", ") : "—",
      nextBadge,
    ];
  });

  return (
    <div className="bg-background_light py-10 md:py-16">
      <div className="container space-y-8">
        <section className="space-y-4">
          <div className="space-y-1">
            <h1 className="font-heading text-3xl font-semibold text-text_primary md:text-4xl">
              Admin Dashboard
            </h1>
            <p className="text-sm text-text_muted">
              Oversee cases, track performance, and celebrate your volunteers.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-4">
            <Card className="border-primary/10 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs uppercase tracking-wide text-text_muted">
                  Open Cases
                </CardDescription>
                <CardTitle className="text-2xl text-text_primary">
                  {(caseRows ?? []).filter(c => (c.status as string) === 'Open').length}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="border-primary/10 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs uppercase tracking-wide text-text_muted">
                  Closed Cases
                </CardDescription>
                <CardTitle className="text-2xl text-text_primary">
                  {(caseRows ?? []).filter(c => (c.status as string) === 'Closed').length}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="border-primary/10 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs uppercase tracking-wide text-text_muted">
                  Active Volunteers
                </CardDescription>
                <CardTitle className="text-2xl text-text_primary">
                  {volunteerUsers?.length || 0}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card className="border-primary/10 bg-white">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs uppercase tracking-wide text-text_muted">
                  Badges Awarded
                </CardDescription>
                <CardTitle className="text-2xl text-text_primary">
                  {volunteerBadgeRows?.length || 0}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>
        </section>

        <section className="grid gap-8 lg:grid-cols-3">
          <Card className="lg:col-span-2 border-primary/10 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-text_primary">Case Overview</CardTitle>
              <CardDescription className="text-xs text-text_muted">
                Quickly see how many cases are assigned, open, or closed, and which senior caseworkers are managing
                them.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
              <div className="flex gap-4 text-xs text-text_primary">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-status_open" /> Open
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full bg-status_closed" /> Closed
                </div>
              </div>
              <div className="overflow-x-auto rounded-2xl bg-background_light p-4">
                <table className="min-w-full text-left text-xs">
                  <thead className="border-b text-[11px] uppercase">
                    <tr>
                      <th className="pb-2 pr-3 font-medium text-text_primary">Case ID</th>
                      <th className="pb-2 pr-3 font-medium text-text_primary">Family Title</th>
                      <th className="pb-2 pr-3 font-medium text-text_primary">Volunteer</th>
                      <th className="pb-2 pr-3 font-medium text-text_primary">CaseWorker</th>
                      <th className="pb-2 pr-3 font-medium text-text_primary">Status</th>
                      <th className="pb-2 pr-3 font-medium text-text_primary">Start Date</th>
                      <th className="pb-2 font-medium text-text_primary">Last Update</th>
                    </tr>
                  </thead>
                  <tbody className="align-middle text-[11px]">
                    {cases.map((row) => (
                      <tr key={row[0]} className="border-t">
                        {row.map((cell, idx) => (
                          <td
                            key={idx}
                            className={`py-2 ${idx < row.length - 1 ? "pr-3" : ""} text-text_primary`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-primary/10 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-text_primary">Badge Rewards Summary</CardTitle>
              <CardDescription className="text-xs text-text_muted">
                Track which volunteers have earned badges and appreciation amounts.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto pt-0">
              <table className="min-w-full text-left text-xs">
                <thead className="border-b text-[11px] uppercase">
                  <tr>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Volunteer</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Badge</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Date Earned</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Reward Amount</th>
                    <th className="pb-2 font-medium text-text_primary">Payout Status</th>
                  </tr>
                </thead>
                <tbody className="align-middle text-[11px]">
                  {payouts.map((row) => (
                    <tr key={`${row[0]}-${row[1]}`} className="border-t">
                      {row.map((cell, idx) => (
                        <td
                          key={idx}
                          className={`py-2 ${idx < row.length - 1 ? "pr-3" : ""} text-text_primary`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-8 lg:grid-cols-3">
          <Card className="lg:col-span-2 border-primary/10 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-text_primary">Volunteer Performance &amp; Badges</CardTitle>
              <CardDescription className="text-xs text-text_muted">
                View how many cases each volunteer has closed and which badges they have unlocked.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto pt-0">
              <table className="min-w-full text-left text-xs">
                <thead className="border-b text-[11px] uppercase">
                  <tr>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Volunteer Name</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Training Complete</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Active Cases</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Closed Cases</th>
                    <th className="pb-2 pr-3 font-medium text-text_primary">Badges Earned</th>
                    <th className="pb-2 font-medium text-text_primary">Next Badge</th>
                  </tr>
                </thead>
                <tbody className="align-middle text-[11px]">
                  {volunteers.map((row) => (
                    <tr key={row[0]} className="border-t">
                      {row.map((cell, idx) => (
                        <td
                          key={idx}
                          className={`py-2 ${idx < row.length - 1 ? "pr-3" : ""} text-text_primary`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <Card className="border-primary/10 bg-white">
            <CardHeader>
              <CardTitle className="text-base text-text_primary">Quick Admin Actions</CardTitle>
              <CardDescription className="text-xs text-text_muted">
                Shortcuts to common workflows.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
              {quickActions.map((action) => (
                <div
                  key={action.title}
                  className="rounded-xl border border-primary/10 bg-background_light px-3 py-3 text-sm"
                >
                  <p className="font-medium text-text_primary">{action.title}</p>
                  <p className="mt-1 text-xs text-text_muted">{action.description}</p>
                  <p className="mt-2 text-xs font-semibold text-primary">{action.cta}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      </div>
    </div>
  );
}
