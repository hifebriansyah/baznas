import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/dashboard.tsx"),
  route("login", "routes/login.tsx"),
  route("permohonan", "routes/permohonan-list.tsx"),
  route("permohonan/baru", "routes/permohonan-create.tsx"),
  route("permohonan/:id", "routes/permohonan-detail.tsx"),
  route("permohonan/:id/assessment", "routes/permohonan-assessment.tsx"),
  route("permohonan/:id/penyaluran", "routes/permohonan-penyaluran.tsx"),
  route("permohonan/:id/penerima", "routes/permohonan-penerima.tsx"),
  route("permohonan/:id/riwayat", "routes/permohonan-riwayat.tsx"),
  route("permohonan/:id/moderasi/:keputusan", "routes/permohonan-moderasi.tsx"),
  route("mustahik", "routes/mustahik-list.tsx"),
  route("mustahik/baru", "routes/mustahik-create.tsx"),
  route("user", "routes/user-list.tsx"),
  route("user/baru", "routes/user-form.tsx", { id: "user-baru" }),
  route("user/:id", "routes/user-form.tsx", { id: "user-ubah" }),
  route("izin", "routes/izin.tsx"),
  route("master/asnaf", "routes/asnaf.tsx"),
  route("master/program", "routes/program.tsx"),
  route("master/jenis-dana", "routes/jenis-dana.tsx"),
  route("mustahik/:id", "routes/mustahik-detail.tsx"),
] satisfies RouteConfig;
