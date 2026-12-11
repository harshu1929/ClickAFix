import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Building2,
  Camera,
  Check,
  ClipboardList,
  Clock3,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import LocationPicker from './components/report/LocationPicker'
import { classifyCivicIssue } from './services/aiService'
import { uploadIssuePhoto } from './services/storageService'
import {
  createComplaint,
  findDuplicateComplaint,
  upvoteComplaint,
} from './services/complaintService'
import {
  ALLOWED_CATEGORIES,
  ALLOWED_SEVERITIES,
  resolveDepartment,
} from './config/departmentRouting'

const acceptedMimeTypes = ['image/jpeg', 'image/png']
const acceptedExtensions = /\.(jpe?g|png)$/i
const MAX_FILE_SIZE = 5 * 1024 * 1024
const CIVIC_CONFIDENCE_THRESHOLD = 0.5

function isUnrelatedCivicPhoto(result) {
  if (!result || typeof result !== 'object') return false

  if (result.is_civic_issue === false || result.valid_civic_issue === false) {
    return true
  }

  const normalizedCategory = String(result.category || '').trim().toLowerCase()
  if (
    !normalizedCategory ||
    normalizedCategory === 'other' ||
    normalizedCategory === 'none' ||
    normalizedCategory === 'invalid' ||
    normalizedCategory === 'unrelated'
  ) {
    return true
  }

  const confidence =
    typeof result.confidence === 'number' ? result.confidence : null
  if (confidence !== null && confidence < CIVIC_CONFIDENCE_THRESHOLD) {
    return true
  }

  return false
}

function IssueReportForm({ user, onSubmitted }) {
  const fileInputRef = useRef(null)
  const videoRef = useRef(null)
  const streamRef = useRef(null)

  const [selectedFile, setSelectedFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [selectedLocation, setSelectedLocation] = useState(null)
  const [manualLocation, setManualLocation] = useState('')

  const [cameraOpen, setCameraOpen] = useState(false)
  const [cameraError, setCameraError] = useState('')

  const [imageKey, setImageKey] = useState(0)
  const [locationKey, setLocationKey] = useState(0)

  const [category, setCategory] = useState('')
  const [severity, setSeverity] = useState('medium')
  const [department, setDepartment] = useState('')
  const [description, setDescription] = useState('')
  const [photoBlockedAsUnrelated, setPhotoBlockedAsUnrelated] = useState(false)

  const [classifying, setClassifying] = useState(false)
  const [aiStatus, setAiStatus] = useState(null)
  const [aiMeta, setAiMeta] = useState({
    confidence: 0,
    fallbackUsed: false,
  })

  const [duplicateMatch, setDuplicateMatch] = useState(null)
  const [upvotingDuplicate, setUpvotingDuplicate] = useState(false)
  const [duplicateUpvoted, setDuplicateUpvoted] = useState(false)

  const [errors, setErrors] = useState({})
  const [submissionError, setSubmissionError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [complaintId, setComplaintId] = useState('')

  useEffect(() => {
    if (!previewUrl) return undefined

    return () => URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach(track => track.stop())
    }
  }, [])

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach(track => track.stop())
    streamRef.current = null
    setCameraOpen(false)
  }

  const validatePhoto = file => {
    const validFile =
      acceptedMimeTypes.includes(file.type) ||
      acceptedExtensions.test(file.name)

    if (!validFile) {
      setErrors(previous => ({
        ...previous,
        photo: 'Choose a JPG, JPEG or PNG image.',
      }))
      return false
    }

    if (file.size > MAX_FILE_SIZE) {
      setErrors(previous => ({
        ...previous,
        photo: 'Image size must be less than 5 MB.',
      }))
      return false
    }

    return true
  }

  const openCamera = async () => {
    setCameraError('')

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera is not supported. Please choose an image from your device.'
      )
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      })

      streamRef.current = stream
      setCameraOpen(true)

      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {
            setCameraError('Could not start camera preview.')
          })
        }
      })
    } catch (error) {
      setCameraError(
        error?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access in browser settings.'
          : 'Unable to open camera. Check camera connection and permissions.'
      )
    }
  }

  const runAiClassification = async (
    file,
    currentDescription = description,
    currentLocation =
      manualLocation || selectedLocation?.address || ''
  ) => {
    if (!file) return

    setClassifying(true)
    setPhotoBlockedAsUnrelated(false)

    setAiStatus({
      type: 'info',
      message: 'Analyzing photo with Gemini AI...',
    })

    try {
      const result = await classifyCivicIssue({
        imageFile: file,
        description: currentDescription,
        locationText: currentLocation,
      })

      setAiMeta({
        confidence:
          typeof result.confidence === 'number'
            ? result.confidence
            : 0,
        fallbackUsed: Boolean(result.fallback_used),
      })

      if (isUnrelatedCivicPhoto(result)) {
        setPhotoBlockedAsUnrelated(true)
        setCategory('')
        setDepartment('')
        setAiStatus({
          type: 'warning',
          message:
            'This photo does not look like a civic or street issue. Please upload a clearer, relevant photo of the problem (such as road damage, garbage, water leak, or broken streetlight).',
        })
        setErrors(previous => ({
          ...previous,
          photo:
            'Please upload a photo showing an actual civic issue before submitting.',
        }))
        return
      }

      const resolvedCategory = ALLOWED_CATEGORIES.includes(result.category)
        ? result.category
        : 'Other'

      const resolvedSeverity = ALLOWED_SEVERITIES.includes(result.severity)
        ? result.severity
        : 'medium'

      const resolvedDepartment =
        result.department || resolveDepartment(resolvedCategory)

      setCategory(resolvedCategory)
      setSeverity(resolvedSeverity)
      setDepartment(resolvedDepartment)

      if (!currentDescription.trim() && result.short_description) {
        setDescription(result.short_description)
      }

      setAiStatus({
        type: result.fallback_used ? 'warning' : 'success',
        message: result.fallback_used
          ? 'AI confidence was low. Please review the suggested details.'
          : `AI detected "${resolvedCategory}" and routed it to ${resolvedDepartment}.`,
      })

      setErrors(previous => ({
        ...previous,
        photo: '',
        category: '',
        ...(result.short_description ? { description: '' } : {}),
      }))
    } catch (error) {
      console.error('AI classification failed:', error)

      setAiStatus({
        type: 'warning',
        message:
          'AI classification failed. Please select the category manually.',
      })
    } finally {
      setClassifying(false)
    }
  }

  const handleFileChange = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (!file) return

    if (!validatePhoto(file)) return

    setSelectedFile(file)
    setPreviewUrl(URL.createObjectURL(file))
    setPhotoBlockedAsUnrelated(false)
    setDuplicateMatch(null)
    setDuplicateUpvoted(false)

    setErrors(previous => ({ ...previous, photo: '' }))
    setSubmissionError('')

    await runAiClassification(file)
  }

  const capturePhoto = () => {
    const video = videoRef.current

    if (!video?.videoWidth || !video?.videoHeight) {
      setCameraError('Camera is not ready. Please try again.')
      return
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight

    const context = canvas.getContext('2d')

    if (!context) {
      setCameraError('Could not capture photo. Please try again.')
      return
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height)

    canvas.toBlob(async blob => {
      if (!blob) {
        setCameraError('Could not capture photo. Please try again.')
        return
      }

      const file = new File(
        [blob],
        `clickafix-${Date.now()}.jpg`,
        { type: 'image/jpeg' }
      )

      if (!validatePhoto(file)) return

      setSelectedFile(file)
      setPreviewUrl(URL.createObjectURL(file))
      setPhotoBlockedAsUnrelated(false)
      setDuplicateMatch(null)
      setDuplicateUpvoted(false)

      setErrors(previous => ({ ...previous, photo: '' }))
      setSubmissionError('')

      stopCamera()

      await runAiClassification(file)
    }, 'image/jpeg', 0.85)
  }

  const removePhoto = () => {
    setSelectedFile(null)
    setPreviewUrl('')
    setAiStatus(null)
    setPhotoBlockedAsUnrelated(false)
    setDuplicateMatch(null)
    setDuplicateUpvoted(false)

    setAiMeta({
      confidence: 0,
      fallbackUsed: false,
    })

    setErrors(previous => ({
      ...previous,
      photo: 'Please upload a photo of the issue.',
    }))
  }

  const handleLocationChange = location => {
    setSelectedLocation(location)
    setDuplicateMatch(null)
    setDuplicateUpvoted(false)

    setErrors(previous => ({
      ...previous,
      location: '',
    }))
  }

  const handleSubmit = async event => {
    event.preventDefault()

    setComplaintId('')
    setSubmissionError('')

    const nextErrors = {}

    if (!selectedFile) {
      nextErrors.photo = 'Please upload a photo of the issue.'
    } else if (photoBlockedAsUnrelated) {
      nextErrors.photo =
        'Please upload a photo showing an actual civic issue before submitting.'
    }

    if (!selectedLocation && !manualLocation.trim()) {
      nextErrors.location =
        'Select your location or enter a street, landmark or neighborhood.'
    }

    if (!category) {
      nextErrors.category = 'Please select an issue category.'
    }

    if (!description.trim()) {
      nextErrors.description = 'Please describe the issue.'
    }

    setErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) return

    if (!user?.id) {
      setSubmissionError('Please sign in before submitting a report.')
      return
    }

    setSubmitting(true)

    try {
      setDuplicateMatch(null)
      setDuplicateUpvoted(false)

      const existingMatch = await findDuplicateComplaint({
        category,
        latitude: selectedLocation?.latitude ?? null,
        longitude: selectedLocation?.longitude ?? null,
        manualLocation:
          manualLocation.trim() || selectedLocation?.address || '',
      })

      if (existingMatch) {
        setDuplicateMatch(existingMatch)
        setSubmitting(false)
        return
      }

      const { publicUrl } = await uploadIssuePhoto(
        selectedFile,
        user.id,
        'complaints'
      )

      const finalDepartment =
        department || resolveDepartment(category)

      const savedComplaint = await createComplaint({
        citizenId: user.id,
        imageUrl: publicUrl,
        category,
        severity,
        department: finalDepartment,
        description: description.trim(),
        latitude: selectedLocation?.latitude ?? null,
        longitude: selectedLocation?.longitude ?? null,
        location:
          manualLocation.trim() ||
          selectedLocation?.address ||
          '',
        locationSource:
          selectedLocation?.source?.toLowerCase() || 'manual',
        aiConfidence: aiMeta.confidence,
        aiFallbackUsed: aiMeta.fallbackUsed,
      })

      setComplaintId(savedComplaint.id)
      onSubmitted?.(savedComplaint)

      setSelectedFile(null)
      setPreviewUrl('')
      setSelectedLocation(null)
      setManualLocation('')
      setPhotoBlockedAsUnrelated(false)
      setDuplicateMatch(null)
      setDuplicateUpvoted(false)

      setImageKey(previous => previous + 1)
      setLocationKey(previous => previous + 1)

      setCategory('')
      setSeverity('medium')
      setDepartment('')
      setDescription('')

      setAiStatus(null)

      setAiMeta({
        confidence: 0,
        fallbackUsed: false,
      })

      setErrors({})
    } catch (error) {
      console.error('Complaint submission failed:', error)

      setSubmissionError(
        error instanceof Error
          ? `Your report could not be saved: ${error.message}`
          : 'Your report could not be saved. Please try again.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpvoteExisting = async () => {
    if (!duplicateMatch?.complaint?.dbId) return

    setUpvotingDuplicate(true)
    setSubmissionError('')

    try {
      const res = await upvoteComplaint(duplicateMatch.complaint.dbId)
      setDuplicateUpvoted(res.upvoted)
      setDuplicateMatch(previous =>
        previous
          ? {
              ...previous,
              complaint: {
                ...previous.complaint,
                upvotesCount: res.upvotesCount,
              },
            }
          : null
      )
    } catch (error) {
      setSubmissionError(
        error instanceof Error
          ? error.message
          : 'Could not register your upvote. Please try again.'
      )
    } finally {
      setUpvotingDuplicate(false)
    }
  }

  return (
    <section
      id="report"
      className="bg-[#12213d] py-20 text-white"
    >
      <div className="mx-auto grid max-w-7xl gap-12 px-5 lg:grid-cols-[.9fr_1.1fr] lg:items-center lg:px-8">

        <div>
          <p className="text-xs font-extrabold uppercase tracking-[.18em] text-blue-300">
            Your city. Your voice.
          </p>

          <h2 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
            Make the first move towards a better street.
          </h2>

          <p className="mt-5 max-w-lg leading-7 text-slate-300">
            Share a photo, add the location and tell us what needs attention.
            Our AI classifies the issue and routes it to the right municipal
            department automatically.
          </p>

          <div className="mt-8 flex flex-wrap gap-5 text-sm text-slate-300">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck size={17} className="text-emerald-300" />
              Citizen-first design
            </span>

            <span className="inline-flex items-center gap-2">
              <Clock3 size={17} className="text-blue-300" />
              Trackable updates
            </span>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-[2rem] bg-white p-5 text-ink shadow-2xl sm:p-7"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xl font-black">Start a report</h3>

              <p className="mt-1 text-sm text-slate-500">
                Upload a photo to auto-fill category and department.
              </p>
            </div>

            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-blue-50 text-brand">
              <ClipboardList />
            </span>
          </div>

          {complaintId && (
            <div
              role="status"
              className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900"
            >
              <div className="flex items-start gap-3">
                <Check
                  size={20}
                  className="mt-0.5 shrink-0 text-emerald-700"
                />

                <div>
                  <p className="font-extrabold">
                    Report submitted successfully
                  </p>

                  <p className="mt-1 text-sm">
                    Your complaint ID is{' '}
                    <span className="font-black">{complaintId}</span>.
                    Status: Reported.
                  </p>

                  <p className="mt-1 text-xs text-emerald-800">
                    Saved to the ClickaFix database and routed to your assigned department.
                  </p>
                </div>
              </div>
            </div>
          )}

          <input
            key={imageKey}
            ref={fileInputRef}
            id="issue-photo-input"
            type="file"
            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
            className="sr-only"
            onChange={handleFileChange}
            aria-label="Choose an issue photo"
          />

          <div className="mt-6">
            <div className="flex items-center justify-between">
              <label
                htmlFor="issue-photo-input"
                className="text-sm font-extrabold"
              >
                Photo <span className="text-rose-600">*</span>
              </label>

              <span className="text-xs text-slate-500">
                JPG or PNG (max 5 MB)
              </span>
            </div>

            <div className="mt-2 overflow-hidden rounded-2xl border-2 border-dashed border-blue-200 bg-blue-50/60 p-4">
              {previewUrl ? (
                <div className="text-center">
                  <img
                    src={previewUrl}
                    alt="Preview of selected civic issue"
                    className="mx-auto max-h-60 w-full rounded-xl object-contain"
                  />

                  <p className="mt-2 break-all text-xs font-semibold text-emerald-700">
                    {selectedFile?.name}
                  </p>

                  <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white"
                    >
                      Choose another
                    </button>

                    <button
                      type="button"
                      onClick={removePhoto}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white"
                    >
                      <Trash2 size={13} />
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex min-h-36 flex-col items-center justify-center text-center">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-brand shadow-sm">
                    <Camera size={23} />
                  </span>

                  <p className="mt-3 font-extrabold">
                    Add a photo of the issue
                  </p>

                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={openCamera}
                      className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      <Camera size={15} />
                      Take Photo
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Upload size={15} />
                      Choose from Gallery
                    </button>
                  </div>
                </div>
              )}
            </div>

            {cameraError && (
              <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">
                {cameraError}
              </p>
            )}

            {errors.photo && (
              <p className="mt-2 text-xs font-semibold text-rose-700">
                {errors.photo}
              </p>
            )}

            {selectedFile && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-700">
                  <Check size={13} className="mr-1 inline" />
                  {selectedFile.name}
                </span>

                <button
                  type="button"
                  onClick={() => runAiClassification(selectedFile)}
                  disabled={classifying}
                  className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline disabled:opacity-50"
                >
                  <Sparkles size={13} />
                  {classifying ? 'Analyzing...' : 'Re-analyze AI'}
                </button>
              </div>
            )}
          </div>

          {cameraOpen && (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-950 p-3">
              <div className="mb-2 flex items-center justify-between text-sm font-bold text-white">
                <span>Camera preview</span>

                <button
                  type="button"
                  onClick={stopCamera}
                  aria-label="Close camera"
                  className="rounded-lg p-1 hover:bg-slate-800"
                >
                  <X size={18} />
                </button>
              </div>

              <video
                ref={videoRef}
                autoPlay
                playsInline
                className="max-h-72 w-full rounded-xl bg-black object-contain"
              />

              <button
                type="button"
                onClick={capturePhoto}
                className="mt-3 w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-blue-700"
              >
                Capture Photo
              </button>
            </div>
          )}

          {aiStatus && (
            <div
              role="status"
              className={`mt-4 rounded-xl border px-3.5 py-3 text-xs leading-5 ${
                aiStatus.type === 'success'
                  ? 'border-blue-200 bg-blue-50 text-blue-950'
                  : aiStatus.type === 'warning'
                    ? 'border-amber-200 bg-amber-50 text-amber-950'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              {classifying ? (
                <Loader2
                  size={15}
                  className="mr-2 inline animate-spin text-brand"
                />
              ) : (
                <Sparkles
                  size={15}
                  className="mr-2 inline text-brand"
                />
              )}

              {aiStatus.message}
            </div>
          )}

          <div className="mt-5">
            <LocationPicker
              key={locationKey}
              onLocationChange={handleLocationChange}
            />

            {selectedLocation && (
              <p className="mt-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                Location selected successfully.
              </p>
            )}

            <label
              htmlFor="manual-location"
              className="mt-4 block text-sm font-extrabold"
            >
              Or enter a street address / landmark
            </label>

            <input
              id="manual-location"
              type="text"
              value={manualLocation}
              onChange={event => {
                setManualLocation(event.target.value)
                setDuplicateMatch(null)
                setDuplicateUpvoted(false)

                if (event.target.value.trim() || selectedLocation) {
                  setErrors(previous => ({
                    ...previous,
                    location: '',
                  }))
                }
              }}
              placeholder="Street address, landmark or neighborhood"
              className="mt-2 w-full rounded-xl border border-slate-200 px-4 py-3 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-brand focus:ring-4 focus:ring-blue-100"
              aria-invalid={Boolean(errors.location)}
              aria-describedby={
                errors.location ? 'location-error' : undefined
              }
            />

            {errors.location && (
              <p
                id="location-error"
                className="mt-2 text-xs font-semibold text-rose-700"
              >
                {errors.location}
              </p>
            )}
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-[1.4fr_.6fr]">
            <div>
              <label
                htmlFor="issue-category"
                className="text-sm font-extrabold"
              >
                Issue category <span className="text-rose-600">*</span>
              </label>

              <select
                id="issue-category"
                value={category}
                onChange={event => {
                  const nextCategory = event.target.value

                  setCategory(nextCategory)
                  setDuplicateMatch(null)
                  setDuplicateUpvoted(false)

                  setDepartment(
                    nextCategory ? resolveDepartment(nextCategory) : ''
                  )

                  if (nextCategory) {
                    setErrors(previous => ({
                      ...previous,
                      category: '',
                    }))
                  }
                }}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-blue-100"
              >
                <option value="">Select a category</option>

                {ALLOWED_CATEGORIES.map(option => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>

              {errors.category && (
                <p className="mt-2 text-xs font-semibold text-rose-700">
                  {errors.category}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="issue-severity"
                className="text-sm font-extrabold"
              >
                Severity
              </label>

              <select
                id="issue-severity"
                value={severity}
                onChange={event => setSeverity(event.target.value)}
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm capitalize text-ink outline-none transition focus:border-brand focus:ring-4 focus:ring-blue-100"
              >
                {ALLOWED_SEVERITIES.map(level => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {department && !photoBlockedAsUnrelated && (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              <Building2 size={15} className="shrink-0 text-brand" />

              <span>
                Assigned Department:{' '}
                <strong className="font-extrabold text-ink">
                  {department}
                </strong>
              </span>
            </div>
          )}

          <div className="mt-5">
            <label
              htmlFor="issue-description"
              className="text-sm font-extrabold"
            >
              Description <span className="text-rose-600">*</span>
            </label>

            <textarea
              id="issue-description"
              value={description}
              onChange={event => {
                setDescription(event.target.value)

                if (event.target.value.trim()) {
                  setErrors(previous => ({
                    ...previous,
                    description: '',
                  }))
                }
              }}
              rows={4}
              placeholder="Describe the issue and where it is affecting the neighborhood..."
              className="mt-2 w-full resize-y rounded-xl border border-slate-200 px-4 py-3 text-sm text-ink outline-none transition placeholder:text-slate-400 focus:border-brand focus:ring-4 focus:ring-blue-100"
            />

            {errors.description && (
              <p className="mt-2 text-xs font-semibold text-rose-700">
                {errors.description}
              </p>
            )}
          </div>

          {duplicateMatch && (
            <div
              role="alert"
              className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
            >
              <p className="font-extrabold">
                Similar open issue already reported ({duplicateMatch.complaint.id})
              </p>

              <p className="mt-1 text-xs leading-5 text-amber-900">
                {duplicateMatch.complaint.description} — Status:{' '}
                <strong>{duplicateMatch.complaint.status}</strong> (
                {duplicateMatch.complaint.upvotesCount} citizens affected
                {duplicateMatch.distanceMeters !== null
                  ? `, ${duplicateMatch.distanceMeters} m away`
                  : ''}
                ).
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleUpvoteExisting}
                  disabled={upvotingDuplicate}
                  className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {duplicateUpvoted
                    ? `Upvoted (+1) · ${duplicateMatch.complaint.upvotesCount} affected`
                    : "I'm facing this too (+1)"}
                </button>
              </div>
            </div>
          )}

          {submissionError && (
            <p
              role="alert"
              className="mt-5 flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm leading-5 text-rose-800"
            >
              <AlertCircle size={17} className="mt-0.5 shrink-0" />
              {submissionError}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || classifying}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-blue-200 transition hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60"
          >
            <ClipboardList size={17} />

            {submitting
              ? 'Uploading & saving report...'
              : 'Submit Report'}
          </button>
        </form>
      </div>
    </section>
  )
}

export default IssueReportForm