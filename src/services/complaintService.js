import { supabase } from '../lib/supabaseClient'
import { resolveDepartment } from '../config/departmentRouting'

function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const R = 6371000
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

function mapComplaintRow(row) {
  return {
    dbId: row.id,
    id: row.complaint_number,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    category: row.category,
    severity: row.severity,
    department: row.department,
    aiConfidence: row.ai_confidence,
    aiFallbackUsed: row.ai_fallback_used,
    description: row.description,
    photo: row.image_url,
    upvotesCount: row.upvotes_count ?? 1,
    upvotedByUserIds: (row.complaint_upvotes || []).map((v) => v.user_id),
    citizenId: row.citizen_id,
    reportedBy: row.citizen?.email ?? '',
    reportedByName: row.citizen?.full_name ?? '',
    assignedTo: row.assignee?.email ?? '',
    assignedToId: row.assigned_to ?? null,
    location: {
      latitude: row.latitude,
      longitude: row.longitude,
      manualDescription: row.location,
      source: row.location_source,
    },
    updates: (row.complaint_updates || []).map((u) => ({
      id: u.id,
      oldStatus: u.old_status,
      newStatus: u.new_status,
      remarks: u.remarks,
      createdAt: u.created_at,
    })),
    resolutionPhotos: (row.resolution_photos || []).map((p) => ({
      id: p.id,
      imageUrl: p.image_url,
      notes: p.notes,
      verifiedLatitude: p.verified_latitude ?? null,
      verifiedLongitude: p.verified_longitude ?? null,
      distanceMeters: p.distance_meters ?? null,
      locationVerified: Boolean(p.location_verified),
      createdAt: p.created_at,
    })),
  }
}

const COMPLAINT_SELECT = `
  *,
  citizen:profiles!complaints_citizen_id_fkey(email, full_name),
  assignee:profiles!complaints_assigned_to_fkey(email, full_name),
  complaint_updates(id, old_status, new_status, remarks, created_at),
  resolution_photos(id, image_url, notes, verified_latitude, verified_longitude, distance_meters, location_verified, created_at),
  complaint_upvotes(user_id)
`

export async function createComplaint({
  citizenId,
  imageUrl,
  category,
  severity = 'medium',
  department,
  description,
  latitude = null,
  longitude = null,
  location = '',
  locationSource = 'manual',
  aiConfidence = 0,
  aiFallbackUsed = false,
}) {
  const resolvedDept = department || resolveDepartment(category)
  if (!resolvedDept) {
    throw new Error('Cannot submit a complaint without a valid municipal department.')
  }

  const { data, error } = await supabase
    .from('complaints')
    .insert({
      citizen_id: citizenId,
      image_url: imageUrl,
      category,
      severity,
      department: resolvedDept,
      description: description.trim(),
      latitude,
      longitude,
      location: location.trim(),
      location_source: locationSource,
      ai_confidence: aiConfidence,
      ai_fallback_used: aiFallbackUsed,
    })
    .select(COMPLAINT_SELECT)
    .single()

  if (error) throw new Error(error.message)
  return mapComplaintRow(data)
}

export async function listAllComplaints() {
  const { data, error } = await supabase
    .from('complaints')
    .select(COMPLAINT_SELECT)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)
  return (data || []).map(mapComplaintRow)
}

export async function listMyComplaints(citizenId) {
  const { data, error } = await supabase
    .from('complaints')
    .select(COMPLAINT_SELECT)
    .eq('citizen_id', citizenId)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)
  return (data || []).map(mapComplaintRow)
}

export async function listDepartmentComplaints(department) {
  const { data, error } = await supabase
    .from('complaints')
    .select(COMPLAINT_SELECT)
    .eq('department', department)
    .order('upvotes_count', { ascending: false })
    .order('created_at', { ascending: true })

  if (error) throw new Error(error.message)
  return (data || []).map(mapComplaintRow)
}

export async function findDuplicateComplaint({
  category,
  latitude = null,
  longitude = null,
  manualLocation = '',
  radiusMeters = 100,
}) {
  if (!category || category === 'Unrelated') return null

  const { data, error } = await supabase
    .from('complaints')
    .select(COMPLAINT_SELECT)
    .eq('category', category)
    .in('status', ['Reported', 'In Progress'])
    .order('upvotes_count', { ascending: false })

  if (error) throw new Error(error.message)

  const hasCoords =
    typeof latitude === 'number' &&
    !Number.isNaN(latitude) &&
    typeof longitude === 'number' &&
    !Number.isNaN(longitude)
  const normalizedInput = manualLocation.trim().toLowerCase()

  for (const row of data || []) {
    if (
      hasCoords &&
      typeof row.latitude === 'number' &&
      typeof row.longitude === 'number'
    ) {
      const distance = Math.round(
        haversineMeters(latitude, longitude, row.latitude, row.longitude)
      )
      if (distance <= radiusMeters) {
        return {
          complaint: mapComplaintRow(row),
          matchReason: 'gps_radius',
          distanceMeters: distance,
        }
      }
    }

    const rowLocation = (row.location || '').trim().toLowerCase()
    if (
      normalizedInput.length >= 4 &&
      rowLocation.length >= 4 &&
      (rowLocation.includes(normalizedInput) || normalizedInput.includes(rowLocation))
    ) {
      return {
        complaint: mapComplaintRow(row),
        matchReason: 'manual_address',
        distanceMeters: null,
      }
    }
  }

  return null
}

export async function upvoteComplaint(complaintDbId) {
  const { data, error } = await supabase.rpc('toggle_complaint_upvote', {
    p_complaint_id: complaintDbId,
  })

  if (error) throw new Error(error.message)
  return {
    upvoted: Boolean(data?.upvoted),
    upvotesCount: Number(data?.upvotes_count ?? 1),
  }
}

export async function updateComplaintStatus({
  dbId,
  officialId,
  oldStatus,
  newStatus,
  remarks = '',
  resolutionImageUrl = '',
  verifiedLatitude = null,
  verifiedLongitude = null,
  distanceMeters = null,
  locationVerified = false,
}) {
  if (newStatus === 'Resolved' && !resolutionImageUrl) {
    throw new Error('A resolution proof photo is required before marking a complaint as Resolved.')
  }

  if (resolutionImageUrl) {
    const { error: photoError } = await supabase
      .from('resolution_photos')
      .insert({
        complaint_id: dbId,
        uploaded_by: officialId,
        image_url: resolutionImageUrl,
        notes: remarks.trim(),
        verified_latitude: verifiedLatitude,
        verified_longitude: verifiedLongitude,
        distance_meters: distanceMeters,
        location_verified: Boolean(locationVerified),
      })

    if (photoError) throw new Error(photoError.message)
  }

  const { error: updateError } = await supabase
    .from('complaints')
    .update({
      status: newStatus,
      assigned_to: officialId,
    })
    .eq('id', dbId)

  if (updateError) throw new Error(updateError.message)

  const { error: logError } = await supabase
    .from('complaint_updates')
    .insert({
      complaint_id: dbId,
      updated_by: officialId,
      old_status: oldStatus,
      new_status: newStatus,
      remarks: remarks.trim(),
    })

  if (logError) throw new Error(logError.message)

  const { data, error: fetchError } = await supabase
    .from('complaints')
    .select(COMPLAINT_SELECT)
    .eq('id', dbId)
    .single()

  if (fetchError) throw new Error(fetchError.message)
  return mapComplaintRow(data)
}