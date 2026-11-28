import { useMemo, useState, type FormEvent } from 'react';

type SfTab =
  | 'dashboard'
  | 'classes'
  | 'students'
  | 'attendance'
  | 'grades'
  | 'assignments'
  | 'announcements';

interface StudentRecord {
  id: number;
  studentNo: string;
  name: string;
  section: string;
  attendance: 'Present' | 'Late' | 'Absent';
  midterm: number;
  final: number;
}

interface AnnouncementItem {
  id: number;
  title: string;
  priority: 'Urgent' | 'Important' | 'Normal';
  date: string;
}

const INITIAL_STUDENTS: StudentRecord[] = [
  { id: 1, studentNo: 'SF-2026-001', name: 'Althea Cruz', section: 'BSCS-3A', attendance: 'Present', midterm: 94, final: 96 },
  { id: 2, studentNo: 'SF-2026-002', name: 'Marcus Villanueva', section: 'BSCS-3A', attendance: 'Present', midterm: 88, final: 91 },
  { id: 3, studentNo: 'SF-2026-003', name: 'Sora Takahashi', section: 'BSCS-3B', attendance: 'Late', midterm: 91, final: 93 },
  { id: 4, studentNo: 'SF-2026-004', name: 'Gabriel Reyes', section: 'BSIT-2A', attendance: 'Absent', midterm: 82, final: 85 },
  { id: 5, studentNo: 'SF-2026-005', name: 'Claire Mendoza', section: 'BSCS-3B', attendance: 'Present', midterm: 96, final: 97 },
  { id: 6, studentNo: 'SF-2026-006', name: 'Nathaniel Lim', section: 'BSIT-2A', attendance: 'Present', midterm: 86, final: 89 },
];

const CLASSES_DATA = [
  { code: 'CS 301', title: 'Data Structures & Algorithms', room: 'Lab 204', schedule: 'Mon / Wed · 09:00', teacher: 'Prof. E. Santos', enrolled: 34 },
  { code: 'WEB 305', title: 'Full-Stack Web Engineering', room: 'Room 112', schedule: 'Tue / Thu · 13:00', teacher: 'Prof. R. Alvarez', enrolled: 29 },
  { code: 'DB 204', title: 'Relational Database Systems', room: 'Lab 108', schedule: 'Mon / Fri · 11:00', teacher: 'Prof. K. Tan', enrolled: 31 },
  { code: 'SE 401', title: 'Software Architecture', room: 'Room 305', schedule: 'Wed / Fri · 15:00', teacher: 'Prof. L. Garcia', enrolled: 27 },
];

const INITIAL_ASSIGNMENTS = [
  { id: 1, title: 'Laravel Sanctum Auth Lab', course: 'WEB 305', due: 'May 18', submitted: 26, total: 29, closed: false },
  { id: 2, title: 'Binary Search Tree Benchmarks', course: 'CS 301', due: 'May 21', submitted: 30, total: 34, closed: false },
  { id: 3, title: 'Normalization & ERD Case Study', course: 'DB 204', due: 'May 24', submitted: 24, total: 31, closed: false },
];

const INITIAL_ANNOUNCEMENTS: AnnouncementItem[] = [
  { id: 1, title: 'Final Examination Schedule Posted for Second Semester', priority: 'Urgent', date: 'Today' },
  { id: 2, title: 'Submit Lab Attendance Logs Before Friday 5:00 PM', priority: 'Important', date: 'Yesterday' },
  { id: 3, title: 'Campus Wi-Fi Maintenance Window — Saturday 02:00 AM', priority: 'Normal', date: 'May 12' },
];

export function StudentFlowApp() {
  const [tab, setTab] = useState<SfTab>('dashboard');
  const [students, setStudents] = useState<StudentRecord[]>(INITIAL_STUDENTS);
  const [studentQuery, setStudentQuery] = useState('');
  const [newStudentName, setNewStudentName] = useState('');
  const [newStudentSection, setNewStudentSection] = useState('BSCS-3A');
  const [assignments, setAssignments] = useState(INITIAL_ASSIGNMENTS);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>(INITIAL_ANNOUNCEMENTS);
  const [newNoticeTitle, setNewNoticeTitle] = useState('');
  const [newNoticePriority, setNewNoticePriority] = useState<AnnouncementItem['priority']>('Important');

  const absentToday = useMemo(
    () => students.filter((s) => s.attendance === 'Absent').length,
    [students],
  );
  const pendingAssignments = useMemo(
    () => assignments.filter((a) => !a.closed).length,
    [assignments],
  );

  const visibleStudents = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter((s) =>
      `${s.studentNo} ${s.name} ${s.section}`.toLowerCase().includes(q),
    );
  }, [students, studentQuery]);

  const handleAddStudent = (e: FormEvent) => {
    e.preventDefault();
    const name = newStudentName.trim();
    if (!name) return;
    const nextNum = String(students.length + 1).padStart(3, '0');
    setStudents((prev) => [
      {
        id: Date.now(),
        studentNo: `SF-2026-${nextNum}`,
        name,
        section: newStudentSection,
        attendance: 'Present',
        midterm: 90,
        final: 92,
      },
      ...prev,
    ]);
    setNewStudentName('');
  };

  const cycleAttendance = (id: number, status: StudentRecord['attendance']) => {
    setStudents((prev) =>
      prev.map((s) => (s.id === id ? { ...s, attendance: status } : s)),
    );
  };

  const handleAddAnnouncement = (e: FormEvent) => {
    e.preventDefault();
    const title = newNoticeTitle.trim();
    if (!title) return;
    setAnnouncements((prev) => [
      { id: Date.now(), title, priority: newNoticePriority, date: 'Just now' },
      ...prev,
    ]);
    setNewNoticeTitle('');
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#f8fafc] text-[#0f172a]">
      {/* Authentic StudentFlow Dark Slate Sidebar */}
      <aside className="flex w-[165px] shrink-0 flex-col bg-[#0f172a] text-[#e2e8f0]">
        <div className="border-b border-white/10 px-4 py-3.5">
          <strong className="block text-sm font-bold text-white">StudentFlow</strong>
          <div className="text-[11px] text-[#94a3b8]">Learning portal</div>
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 p-2">
          {(
            [
              ['dashboard', 'Dashboard'],
              ['classes', 'Classes'],
              ['students', 'Students'],
              ['attendance', 'Attendance'],
              ['grades', 'Grades'],
              ['assignments', 'Assignments'],
              ['announcements', 'Announcements'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`w-full cursor-pointer rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                tab === id
                  ? 'bg-[#0f766e] text-white'
                  : 'text-[#cbd5e1] hover:bg-white/10 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center justify-between border-b border-[#cbd5e1] bg-white px-5 py-2.5">
          <span className="text-xs font-semibold text-[#0f766e]">StudentFlow Portal</span>
          <span className="text-xs text-[#0f172a]">
            <strong>Rain Admin</strong> <span className="text-[#64748b]">(admin)</span>
          </span>
        </header>

        <main className="flex-1 overflow-y-auto p-5">
          {tab === 'dashboard' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-lg font-bold text-[#0f172a]">Admin Dashboard</h2>
                <p className="text-xs text-[#64748b]">Overview of the school system</p>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#cbd5e1] bg-white p-3.5">
                  <div className="text-[11px] font-medium text-[#64748b]">Total Students</div>
                  <div className="mt-1 text-2xl font-bold text-[#0f172a]">{students.length}</div>
                </div>
                <div className="rounded-xl border border-[#cbd5e1] bg-white p-3.5">
                  <div className="text-[11px] font-medium text-[#64748b]">Total Classes</div>
                  <div className="mt-1 text-2xl font-bold text-[#1e293b]">
                    {CLASSES_DATA.length}
                  </div>
                </div>
                <div className="rounded-xl border border-[#cbd5e1] bg-white p-3.5">
                  <div className="text-[11px] font-medium text-[#64748b]">Total Teachers</div>
                  <div className="mt-1 text-2xl font-bold text-[#0f766e]">12</div>
                </div>
                <div className="rounded-xl border border-[#cbd5e1] bg-white p-3.5">
                  <div className="text-[11px] font-medium text-[#64748b]">Absent Today</div>
                  <div className="mt-1 text-2xl font-bold text-[#b91c1c]">{absentToday}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#cbd5e1] bg-white p-4">
                  <div className="text-[11px] font-medium text-[#64748b]">Pending Assignments</div>
                  <div className="mt-1 text-2xl font-bold text-[#334155]">
                    {pendingAssignments}
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('assignments')}
                    className="mt-2 cursor-pointer text-xs font-medium text-[#0f766e] hover:underline"
                  >
                    Manage assignments →
                  </button>
                </div>

                <div className="rounded-xl border border-[#cbd5e1] bg-white p-4">
                  <h3 className="mb-2 text-xs font-bold text-[#0f172a]">Recent Announcements</h3>
                  <div className="space-y-1.5">
                    {announcements.slice(0, 3).map((a) => (
                      <div key={a.id} className="flex items-start gap-2 text-xs">
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${
                            a.priority === 'Urgent'
                              ? 'bg-[#b91c1c]'
                              : a.priority === 'Important'
                                ? 'bg-[#d97706]'
                                : 'bg-[#64748b]'
                          }`}
                        >
                          {a.priority}
                        </span>
                        <span className="line-clamp-1 text-[#334155]">{a.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'classes' && (
            <div className="space-y-3">
              <h2 className="text-base font-bold">Classes</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {CLASSES_DATA.map((c) => (
                  <div key={c.code} className="rounded-xl border border-[#cbd5e1] bg-white p-4">
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-[#0f766e]/10 px-2 py-0.5 text-[11px] font-bold text-[#0f766e]">
                        {c.code}
                      </span>
                      <span className="text-[11px] text-[#64748b]">{c.enrolled} students</span>
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-[#0f172a]">{c.title}</h3>
                    <p className="mt-1 text-xs text-[#64748b]">
                      {c.teacher} · {c.room}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#475569]">{c.schedule}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'students' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">Students Directory</h2>
                <input
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  placeholder="Search student..."
                  className="rounded-lg border border-[#cbd5e1] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#0f766e]"
                />
              </div>

              <form onSubmit={handleAddStudent} className="flex flex-wrap gap-2 rounded-xl border border-[#cbd5e1] bg-white p-3">
                <input
                  type="text"
                  value={newStudentName}
                  onChange={(e) => setNewStudentName(e.target.value)}
                  placeholder="New student full name"
                  className="min-w-[160px] flex-1 rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs outline-none"
                />
                <select
                  value={newStudentSection}
                  onChange={(e) => setNewStudentSection(e.target.value)}
                  className="rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs outline-none"
                >
                  <option value="BSCS-3A">BSCS-3A</option>
                  <option value="BSCS-3B">BSCS-3B</option>
                  <option value="BSIT-2A">BSIT-2A</option>
                </select>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115e59]"
                >
                  + Add Student
                </button>
              </form>

              <div className="overflow-hidden rounded-xl border border-[#cbd5e1] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#cbd5e1] bg-[#f8fafc] text-[11px] text-[#64748b]">
                    <tr>
                      <th className="px-3 py-2">ID</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleStudents.map((s) => (
                      <tr key={s.id} className="border-b border-[#e2e8f0] last:border-none">
                        <td className="px-3 py-2 font-mono text-[11px] text-[#64748b]">
                          {s.studentNo}
                        </td>
                        <td className="px-3 py-2 font-semibold">{s.name}</td>
                        <td className="px-3 py-2">{s.section}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                              s.attendance === 'Present'
                                ? 'bg-emerald-50 text-emerald-700'
                                : s.attendance === 'Late'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {s.attendance}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'attendance' && (
            <div className="space-y-3">
              <div>
                <h2 className="text-base font-bold">Daily Attendance Sheet</h2>
                <p className="text-xs text-[#64748b]">
                  Click status buttons to update today&apos;s live attendance
                </p>
              </div>
              <div className="space-y-2">
                {students.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-[#cbd5e1] bg-white px-3.5 py-2.5"
                  >
                    <div>
                      <p className="text-xs font-semibold">{s.name}</p>
                      <p className="text-[11px] text-[#64748b]">
                        {s.studentNo} · {s.section}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {(['Present', 'Late', 'Absent'] as const).map((status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => cycleAttendance(s.id, status)}
                          className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                            s.attendance === status
                              ? status === 'Present'
                                ? 'bg-[#0f766e] text-white'
                                : status === 'Late'
                                  ? 'bg-amber-600 text-white'
                                  : 'bg-[#b91c1c] text-white'
                              : 'bg-[#f1f5f9] text-[#475569] hover:bg-[#e2e8f0]'
                          }`}
                        >
                          {status}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'grades' && (
            <div className="space-y-3">
              <h2 className="text-base font-bold">Gradebook</h2>
              <div className="overflow-hidden rounded-xl border border-[#cbd5e1] bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#cbd5e1] bg-[#f8fafc] text-[11px] text-[#64748b]">
                    <tr>
                      <th className="px-3 py-2">Student</th>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2">Midterm</th>
                      <th className="px-3 py-2">Final</th>
                      <th className="px-3 py-2">Average</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((s) => {
                      const avg = ((s.midterm + s.final) / 2).toFixed(1);
                      return (
                        <tr key={s.id} className="border-b border-[#e2e8f0] last:border-none">
                          <td className="px-3 py-2 font-semibold">{s.name}</td>
                          <td className="px-3 py-2 text-[#64748b]">{s.section}</td>
                          <td className="px-3 py-2 tabular-nums">{s.midterm}</td>
                          <td className="px-3 py-2 tabular-nums">{s.final}</td>
                          <td className="px-3 py-2 font-bold text-[#0f766e] tabular-nums">{avg}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'assignments' && (
            <div className="space-y-3">
              <h2 className="text-base font-bold">Assignments</h2>
              <div className="space-y-2.5">
                {assignments.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-xl border border-[#cbd5e1] bg-white p-3.5"
                  >
                    <div>
                      <span className="text-[10px] font-bold text-[#0f766e]">{a.course}</span>
                      <p className="text-xs font-bold">{a.title}</p>
                      <p className="text-[11px] text-[#64748b]">
                        Due {a.due} · {a.submitted}/{a.total} submitted
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAssignments((prev) =>
                          prev.map((x) => (x.id === a.id ? { ...x, closed: !x.closed } : x)),
                        )
                      }
                      className={`cursor-pointer rounded-lg px-3 py-1.5 text-[11px] font-semibold ${
                        a.closed
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-[#0f172a] text-white'
                      }`}
                    >
                      {a.closed ? 'Graded' : 'Mark Graded'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'announcements' && (
            <div className="space-y-3">
              <h2 className="text-base font-bold">Announcements</h2>
              <form onSubmit={handleAddAnnouncement} className="flex flex-wrap gap-2 rounded-xl border border-[#cbd5e1] bg-white p-3">
                <input
                  type="text"
                  value={newNoticeTitle}
                  onChange={(e) => setNewNoticeTitle(e.target.value)}
                  placeholder="Post a new announcement..."
                  className="min-w-[180px] flex-1 rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs outline-none"
                />
                <select
                  value={newNoticePriority}
                  onChange={(e) =>
                    setNewNoticePriority(e.target.value as AnnouncementItem['priority'])
                  }
                  className="rounded-lg border border-[#cbd5e1] px-2.5 py-1.5 text-xs outline-none"
                >
                  <option value="Urgent">Urgent</option>
                  <option value="Important">Important</option>
                  <option value="Normal">Normal</option>
                </select>
                <button
                  type="submit"
                  className="cursor-pointer rounded-lg bg-[#0f766e] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115e59]"
                >
                  Publish
                </button>
              </form>

              <div className="space-y-2">
                {announcements.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-xl border border-[#cbd5e1] bg-white px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${
                          a.priority === 'Urgent'
                            ? 'bg-[#b91c1c]'
                            : a.priority === 'Important'
                              ? 'bg-[#d97706]'
                              : 'bg-[#64748b]'
                        }`}
                      >
                        {a.priority}
                      </span>
                      <span className="text-xs font-medium">{a.title}</span>
                    </div>
                    <span className="text-[11px] text-[#64748b]">{a.date}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
