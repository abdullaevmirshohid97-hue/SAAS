# Eski RLS testlari (ishga tushirilmaydi)

Bu fayllar dastlabki sxema uchun yozilgan va CI'da **hech qachon ishlamagan**:
`SET ROLE authenticated` yo'q edi (postgres superuser RLS'ni chetlab o'tadi),
`created_by` ga matn (`'user-a'`) yozilardi, ustunlar hozirgi sxemaga mos emas.

2026-11-25 dan haqiqiy izolyatsiya testlari: `tests/rls/specs/` (Supabase lokal
steki ustida, CI "DB migrations + RLS" job'i). Bu yerdagi g'oyalarni o'sha
uslubda (rol + JWT claim, natija temp jadvalga, keyin pgTAP tekshiruvi)
qayta yozish mumkin.
