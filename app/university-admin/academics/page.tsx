"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowLeft, BookOpen, Building2, Landmark, Pencil, Plus, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useToast } from "@/hooks/use-toast"

interface Campus {
  id: number
  name: string
  code: string
  location: string | null
  departmentCount: number
}
interface Department {
  id: number
  campusId: number
  campusName: string
  name: string
  code: string
  courseCount: number
}
interface Course {
  id: number
  departmentId: number
  departmentName: string
  name: string
  code: string
  credits: number | null
  description: string | null
}

type Kind = "campus" | "department" | "course"
const API: Record<Kind, string> = {
  campus: "/api/admin/campuses",
  department: "/api/admin/departments",
  course: "/api/admin/courses",
}
const LABEL: Record<Kind, string> = { campus: "Campus", department: "Department", course: "Course" }

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
  })
  if (res.status === 204) return undefined as T
  const json = await res.json().catch(() => ({}))
  if (!res.ok || json.success === false) {
    throw new Error(json.error || `Request failed (${res.status})`)
  }
  return json.data as T
}

interface FormState {
  name: string
  code: string
  location: string
  credits: string
  description: string
  parentId: string
}
const EMPTY_FORM: FormState = { name: "", code: "", location: "", credits: "", description: "", parentId: "" }

export default function AcademicStructurePage() {
  const { toast } = useToast()
  const [tab, setTab] = useState<string>("campuses")
  const [campuses, setCampuses] = useState<Campus[]>([])
  const [departments, setDepartments] = useState<Department[]>([])
  const [courses, setCourses] = useState<Course[]>([])
  const [deptCampus, setDeptCampus] = useState<string>("")
  const [courseDept, setCourseDept] = useState<string>("")
  const [allDepartments, setAllDepartments] = useState<Department[]>([])
  const [loading, setLoading] = useState(true)

  const [dialog, setDialog] = useState<{ kind: Kind; editId: number | null } | null>(null)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)

  const fail = useCallback(
    (e: unknown) =>
      toast({
        title: "Something went wrong",
        description: e instanceof Error ? e.message : String(e),
        variant: "destructive",
      }),
    [toast]
  )

  const loadCampuses = useCallback(async () => {
    const list = await api<Campus[]>(API.campus)
    setCampuses(list)
    setDeptCampus((cur) => (cur && list.some((c) => String(c.id) === cur) ? cur : list[0] ? String(list[0].id) : ""))
  }, [])

  const loadAllDepartments = useCallback(async () => {
    const list = await api<Department[]>(API.department)
    setAllDepartments(list)
    setCourseDept((cur) => (cur && list.some((d) => String(d.id) === cur) ? cur : list[0] ? String(list[0].id) : ""))
  }, [])

  const refreshAll = useCallback(async () => {
    try {
      await Promise.all([loadCampuses(), loadAllDepartments()])
    } catch (e) {
      fail(e)
    } finally {
      setLoading(false)
    }
  }, [loadCampuses, loadAllDepartments, fail])

  useEffect(() => {
    refreshAll()
  }, [refreshAll])

  useEffect(() => {
    if (!deptCampus) return setDepartments([])
    api<Department[]>(`${API.department}?campusId=${deptCampus}`).then(setDepartments).catch(fail)
  }, [deptCampus, campuses, allDepartments, fail])

  useEffect(() => {
    if (!courseDept) return setCourses([])
    api<Course[]>(`${API.course}?departmentId=${courseDept}`).then(setCourses).catch(fail)
  }, [courseDept, allDepartments, fail])

  const openCreate = (kind: Kind) => {
    setForm({
      ...EMPTY_FORM,
      parentId: kind === "department" ? deptCampus : kind === "course" ? courseDept : "",
    })
    setDialog({ kind, editId: null })
  }

  const openEdit = (kind: Kind, row: Campus | Department | Course) => {
    setForm({
      name: row.name,
      code: row.code,
      location: (row as Campus).location || "",
      credits: (row as Course).credits == null ? "" : String((row as Course).credits),
      description: (row as Course).description || "",
      parentId:
        kind === "department"
          ? String((row as Department).campusId)
          : kind === "course"
            ? String((row as Course).departmentId)
            : "",
    })
    setDialog({ kind, editId: row.id })
  }

  const save = async () => {
    if (!dialog) return
    const { kind, editId } = dialog
    const body: Record<string, unknown> = { name: form.name, code: form.code }
    if (kind === "campus") body.location = form.location
    if (kind === "department") body.campusId = Number(form.parentId)
    if (kind === "course") {
      body.departmentId = Number(form.parentId)
      body.credits = form.credits === "" ? null : Number(form.credits)
      body.description = form.description
    }
    setSaving(true)
    try {
      await api(editId ? `${API[kind]}/${editId}` : API[kind], {
        method: editId ? "PATCH" : "POST",
        body: JSON.stringify(body),
      })
      toast({ title: `${LABEL[kind]} ${editId ? "updated" : "added"}`, description: form.name })
      setDialog(null)
      await refreshAll()
    } catch (e) {
      fail(e)
    } finally {
      setSaving(false)
    }
  }

  const selectedCampus = useMemo(() => campuses.find((c) => String(c.id) === deptCampus), [campuses, deptCampus])
  const selectedDept = useMemo(
    () => allDepartments.find((d) => String(d.id) === courseDept),
    [allDepartments, courseDept]
  )

  const rowActions = (kind: Kind, row: Campus | Department | Course) => (
    <div className="flex justify-end gap-2">
      <Button variant="outline" size="sm" onClick={() => openEdit(kind, row)} aria-label={`Edit ${row.name}`}>
        <Pencil className="h-4 w-4" /> Edit
      </Button>
    </div>
  )

  const empty = (text: string, cols: number) => (
    <TableRow>
      <TableCell colSpan={cols} className="py-10 text-center text-muted-foreground">
        {loading ? "Loading…" : text}
      </TableCell>
    </TableRow>
  )

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-8 space-y-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <Link href="/university-admin" className="mb-2 inline-flex items-center text-sm text-muted-foreground hover:text-primary">
              <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
            </Link>
            <h2 className="text-3xl font-bold text-foreground">Campuses, Departments &amp; Courses</h2>
            <p className="text-muted-foreground">Manage your institution&apos;s academic structure in metaCAMPUS.</p>
          </div>
          <Link href="/university-admin/transcript">
            <Button size="lg" variant="outline">
              <Users className="mr-2 h-5 w-5" /> Manage Students
            </Button>
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {[
            { icon: Landmark, label: "Campuses", value: campuses.length },
            { icon: Building2, label: "Departments", value: allDepartments.length },
            {
              icon: BookOpen,
              label: "Courses",
              value: allDepartments.reduce((n, d) => n + (d.courseCount || 0), 0),
            },
          ].map(({ icon: Icon, label, value }) => (
            <Card key={label} className="border-border">
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center text-sm font-medium text-muted-foreground">
                  <Icon className="mr-2 h-4 w-4 text-primary" /> {label}
                </CardTitle>
                <div className="text-2xl font-bold text-foreground">{value}</div>
              </CardHeader>
            </Card>
          ))}
        </div>

        <Tabs value={tab} onValueChange={setTab} className="space-y-6">
          <TabsList>
            <TabsTrigger value="campuses">Campuses</TabsTrigger>
            <TabsTrigger value="departments">Departments</TabsTrigger>
            <TabsTrigger value="courses">Courses</TabsTrigger>
          </TabsList>

          {/* Campuses */}
          <TabsContent value="campuses">
            <Card className="border-border">
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle>Campuses</CardTitle>
                  <CardDescription>{campuses.length} campus(es)</CardDescription>
                </div>
                <Button onClick={() => openCreate("campus")}>
                  <Plus className="h-4 w-4" /> Add campus
                </Button>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead>Departments</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {campuses.length === 0
                      ? empty("No campuses yet. Add your first campus.", 5)
                      : campuses.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell><Badge variant="secondary" className="font-mono">{c.code}</Badge></TableCell>
                            <TableCell className="font-medium">{c.name}</TableCell>
                            <TableCell className="text-muted-foreground">{c.location || "—"}</TableCell>
                            <TableCell>{c.departmentCount}</TableCell>
                            <TableCell>{rowActions("campus", c)}</TableCell>
                          </TableRow>
                        ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Departments */}
          <TabsContent value="departments">
            <Card className="border-border">
              <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle>Departments</CardTitle>
                  <CardDescription>
                    {selectedCampus ? `${departments.length} department(s) at ${selectedCampus.name}` : "Add a campus first"}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Select value={deptCampus} onValueChange={setDeptCampus} disabled={campuses.length === 0}>
                    <SelectTrigger className="w-56" aria-label="Campus">
                      <SelectValue placeholder="Choose a campus" />
                    </SelectTrigger>
                    <SelectContent>
                      {campuses.map((c) => (
                        <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button onClick={() => openCreate("department")} disabled={!deptCampus}>
                    <Plus className="h-4 w-4" /> Add department
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Courses</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {departments.length === 0
                      ? empty(deptCampus ? "No departments on this campus yet." : "Add a campus first.", 4)
                      : departments.map((d) => (
                          <TableRow key={d.id}>
                            <TableCell><Badge variant="secondary" className="font-mono">{d.code}</Badge></TableCell>
                            <TableCell className="font-medium">{d.name}</TableCell>
                            <TableCell>{d.courseCount}</TableCell>
                            <TableCell>{rowActions("department", d)}</TableCell>
                          </TableRow>
                        ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Courses */}
          <TabsContent value="courses">
            <Card className="border-border">
              <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <CardTitle>Courses</CardTitle>
                  <CardDescription>
                    {selectedDept
                      ? `${courses.length} course(s) in ${selectedDept.name} · ${selectedDept.campusName}`
                      : "Add a department first"}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Select value={courseDept} onValueChange={setCourseDept} disabled={allDepartments.length === 0}>
                    <SelectTrigger className="w-72" aria-label="Department">
                      <SelectValue placeholder="Choose a department" />
                    </SelectTrigger>
                    <SelectContent>
                      {allDepartments.map((d) => (
                        <SelectItem key={d.id} value={String(d.id)}>
                          {d.campusName} · {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button onClick={() => openCreate("course")} disabled={!courseDept}>
                    <Plus className="h-4 w-4" /> Add course
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Credits</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {courses.length === 0
                      ? empty(courseDept ? "No courses in this department yet." : "Add a department first.", 5)
                      : courses.map((k) => (
                          <TableRow key={k.id}>
                            <TableCell><Badge variant="secondary" className="font-mono">{k.code}</Badge></TableCell>
                            <TableCell className="font-medium">{k.name}</TableCell>
                            <TableCell>{k.credits ?? "—"}</TableCell>
                            <TableCell className="max-w-xs truncate text-muted-foreground">{k.description || "—"}</TableCell>
                            <TableCell>{rowActions("course", k)}</TableCell>
                          </TableRow>
                        ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Add / edit dialog */}
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent>
          {dialog && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                save()
              }}
              className="space-y-4"
            >
              <DialogHeader>
                <DialogTitle>
                  {dialog.editId ? "Edit" : "Add"} {LABEL[dialog.kind].toLowerCase()}
                </DialogTitle>
                <DialogDescription>
                  Codes must be unique{dialog.kind === "campus" ? "" : dialog.kind === "department" ? " within a campus" : " within a department"}.
                </DialogDescription>
              </DialogHeader>

              {dialog.kind === "department" && (
                <div className="space-y-2">
                  <Label>Campus</Label>
                  <Select value={form.parentId} onValueChange={(v) => setForm({ ...form, parentId: v })}>
                    <SelectTrigger aria-label="Campus"><SelectValue placeholder="Choose a campus" /></SelectTrigger>
                    <SelectContent>
                      {campuses.map((c) => (
                        <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {dialog.kind === "course" && (
                <div className="space-y-2">
                  <Label>Department</Label>
                  <Select value={form.parentId} onValueChange={(v) => setForm({ ...form, parentId: v })}>
                    <SelectTrigger aria-label="Department"><SelectValue placeholder="Choose a department" /></SelectTrigger>
                    <SelectContent>
                      {allDepartments.map((d) => (
                        <SelectItem key={d.id} value={String(d.id)}>{d.campusName} · {d.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="ac-code">Code</Label>
                  <Input id="ac-code" value={form.code} maxLength={20} required
                    onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. CS101" />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="ac-name">Name</Label>
                  <Input id="ac-name" value={form.name} maxLength={160} required
                    onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
              </div>

              {dialog.kind === "campus" && (
                <div className="space-y-2">
                  <Label htmlFor="ac-location">Location (optional)</Label>
                  <Input id="ac-location" value={form.location} maxLength={120}
                    onChange={(e) => setForm({ ...form, location: e.target.value })} />
                </div>
              )}
              {dialog.kind === "course" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="ac-credits">Credits (optional)</Label>
                    <Input id="ac-credits" type="number" min={0} max={60} value={form.credits}
                      onChange={(e) => setForm({ ...form, credits: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ac-desc">Description (optional)</Label>
                    <Textarea id="ac-desc" rows={3} maxLength={1000} value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                </>
              )}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancel</Button>
                <Button type="submit" disabled={saving}>
                  {saving ? "Saving…" : dialog.editId ? "Save changes" : `Add ${LABEL[dialog.kind].toLowerCase()}`}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

    </div>
  )
}
