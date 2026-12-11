
import { useState } from 'react'
import {
  calculateDistanceMeters,
  isWithinVerificationRadius,
} from '../utils/geoUtils'
import { uploadIssuePhoto } from '../services/storageService'

// Get the original complaint GPS coordinates safely.
const getComplaintCoordinates = report => {
  const rawLatitude =
    report?.location?.latitude ?? report?.latitude

  const rawLongitude =
    report?.location?.longitude ?? report?.longitude

  // Null or empty values must not become 0, 0.
  if (
    rawLatitude === null ||
    rawLatitude === undefined ||
    rawLatitude === '' ||
    rawLongitude === null ||
    rawLongitude === undefined ||
    rawLongitude === ''
  ) {
    return null
  }

  const latitude = Number(rawLatitude)
  const longitude = Number(rawLongitude)

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 || latitude > 90 ||
    longitude < -180 || longitude > 180
  ) {
    return null
  }

  return { latitude, longitude }
}

// Convert GPS coordinates into a readable address.
const getAddress = async (latitude, longitude) => {
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`
    )

    if (!response.ok) {
      throw new Error('Address lookup failed')
    }

    const data = await response.json()

    return data.display_name || `${latitude}, ${longitude}`
  } catch {
    return `${latitude}, ${longitude}`
  }
}

// Capture fresh GPS coordinates from the browser.
const captureGPS = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(
        new Error('Your browser does not support GPS location.')
      )
      return
    }

    navigator.geolocation.getCurrentPosition(
      resolve,
      error => reject(
        new Error(
          error.code === error.PERMISSION_DENIED
            ? 'Location permission was denied. Please allow location access.'
            : error.code === error.TIMEOUT
              ? 'GPS request timed out. Please try again.'
              : 'Unable to get your current location. Please try again.'
        )
      ),
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
      }
    )
  })

// Wrap long watermark text into multiple lines.
const wrapText = (context, text, maxWidth) => {
  const words = String(text).split(' ')
  const lines = []
  let line = ''

  words.forEach(word => {
    const testLine = line ? `${line} ${word}` : word

    if (
      context.measureText(testLine).width > maxWidth &&
      line
    ) {
      lines.push(line)
      line = word
    } else {
      line = testLine
    }
  })

  if (line) {
    lines.push(line)
  }

  return lines
}

// Add GPS information visibly onto the actual image.
const createWatermarkedPhoto = async (file, gps) => {
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')

  if (!context) {
    image.close()
    throw new Error('Unable to prepare the photo watermark.')
  }

  const width = image.width
  const height = image.height

  const scale = Math.max(1, width / 1200)
  const fontSize = Math.max(14, 25 * scale)
  const lineHeight = fontSize * 1.5
  const padding = fontSize

  canvas.width = width

  context.font = `${fontSize}px Arial`

  const details = [
    `Location: ${gps.address}`,
    `Latitude: ${gps.latitude.toFixed(6)}  Longitude: ${gps.longitude.toFixed(6)}`,
    `Date & Time: ${gps.capturedAt.toLocaleString()}`,
    `GPS Accuracy: ±${Math.round(gps.accuracy)} metres`,
  ]

  const lines = details.flatMap(detail =>
    wrapText(context, detail, width - padding * 2)
  )

  const footerHeight =
    padding * 2 + lines.length * lineHeight

  canvas.height = height + footerHeight

  context.drawImage(image, 0, 0, width, height)
  image.close()

  context.fillStyle = 'rgba(0, 0, 0, 0.82)'
  context.fillRect(0, height, width, footerHeight)

  context.fillStyle = '#ffffff'
  context.font = `bold ${fontSize}px Arial`
  context.textBaseline = 'top'

  lines.forEach((line, index) => {
    context.fillText(
      line,
      padding,
      height + padding + index * lineHeight
    )
  })

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => {
        if (!blob) {
          reject(
            new Error('Could not create the watermarked photo.')
          )
          return
        }

        resolve(
          new File(
            [blob],
            `geotagged-resolution-${Date.now()}.jpg`,
            { type: 'image/jpeg' }
          )
        )
      },
      'image/jpeg',
      0.9
    )
  })
}

export default function GeoTagResolution({
  report,
  user,
  onCancel,
  onComplete,
}) {
  const [gps, setGps] = useState(null)
  const [distance, setDistance] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [loadingGPS, setLoadingGPS] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const complaintGPS = getComplaintCoordinates(report)

  // Verify the official's current location.
  const handleVerifyLocation = async () => {
    setError('')
    setMessage('')
    setGps(null)
    setDistance(null)

    setLoadingGPS(true)

    try {
      const position = await captureGPS()

      const latitude = position.coords.latitude
      const longitude = position.coords.longitude
      const accuracy = position.coords.accuracy

      const capturedAt = new Date(
        position.timestamp || Date.now()
      )

      const address = await getAddress(
        latitude,
        longitude
      )

      const currentGPS = {
        latitude,
        longitude,
        accuracy,
        address,
        capturedAt,
      }

      if (complaintGPS) {
        const calculatedDistance =
          calculateDistanceMeters(
            complaintGPS.latitude,
            complaintGPS.longitude,
            latitude,
            longitude
          )

        setDistance(calculatedDistance)

        if (
          !isWithinVerificationRadius(calculatedDistance)
        ) {
          setGps(currentGPS)

          setError(
            `Location verification failed. You are ${Math.round(calculatedDistance)} metres from the complaint location. The allowed distance is 150 metres.`
          )

          return
        }

        setMessage(
          `Location verified. You are ${Math.round(calculatedDistance)} metres from the complaint location.`
        )
      } else {
        setMessage(
          'No original complaint GPS is available. Your current GPS will be recorded as visit evidence, without claiming a distance match.'
        )
      }

      setGps(currentGPS)
    } catch (err) {
      setError(
        err.message || 'Unable to verify your location.'
      )
    } finally {
      setLoadingGPS(false)
    }
  }

  // Validate the selected resolution image.
  const handlePhotoChange = event => {
    const selectedFile = event.target.files?.[0]

    setError('')
    setPhoto(null)

    if (!selectedFile) return

    if (
      !['image/jpeg', 'image/png'].includes(selectedFile.type)
    ) {
      setError('Please select a JPG or PNG image.')
      event.target.value = ''
      return
    }

    if (selectedFile.size > 5 * 1024 * 1024) {
      setError('The image must be 5 MB or smaller.')
      event.target.value = ''
      return
    }

    setPhoto(selectedFile)
  }

  // Watermark and upload the resolution proof.
  const handleUpload = async () => {
    setError('')

    if (!gps) {
      setError('Please verify your current location first.')
      return
    }

    if (
      complaintGPS &&
      (
        distance === null ||
        !isWithinVerificationRadius(distance)
      )
    ) {
      setError(
        'Location verification must pass before continuing.'
      )
      return
    }

    if (!photo) {
      setError('Please select a resolution photo.')
      return
    }

    if (!user?.id) {
      setError('Official user information is missing.')
      return
    }

    setUploading(true)

    try {
      const watermarkedPhoto =
        await createWatermarkedPhoto(photo, gps)

      const uploadResult = await uploadIssuePhoto(
        watermarkedPhoto,
        user.id,
        'resolutions'
      )

      const completed = await onComplete({
        resolutionImageUrl: uploadResult.publicUrl,
        verifiedLatitude: gps.latitude,
        verifiedLongitude: gps.longitude,
        distanceMeters: distance,
        locationVerified: Boolean(
          complaintGPS &&
          distance !== null &&
          isWithinVerificationRadius(distance)
        ),
      })

      if (completed === false) {
        setError(
          'The proof was uploaded, but the complaint status could not be updated. Please contact your team.'
        )
      }
    } catch (err) {
      setError(
        err.message || 'Unable to upload resolution proof.'
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
      <h2 className="mb-2 text-lg font-semibold text-gray-900">
        Verify Location & Submit Resolution Proof
      </h2>

      <p className="mb-4 text-sm text-gray-600">
        Capture your current GPS location before uploading the resolution photo.
      </p>

      <button
        type="button"
        onClick={handleVerifyLocation}
        disabled={loadingGPS || uploading}
        className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
      >
        {loadingGPS
          ? 'Getting GPS location...'
          : 'Verify My Location'}
      </button>

      {gps && (
        <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
          <p>
            <strong>Address:</strong> {gps.address}
          </p>

          <p>
            <strong>Latitude:</strong> {gps.latitude}
          </p>

          <p>
            <strong>Longitude:</strong> {gps.longitude}
          </p>

          <p>
            <strong>Date & Time:</strong>{' '}
            {gps.capturedAt.toLocaleString()}
          </p>

          <p>
            <strong>GPS Accuracy:</strong>{' '}
            ±{Math.round(gps.accuracy)} metres
          </p>

          {complaintGPS && distance !== null && (
            <p>
              <strong>Distance from complaint:</strong>{' '}
              {Math.round(distance)} metres
            </p>
          )}

          {!complaintGPS && (
            <p className="mt-2">
              Original complaint has no GPS coordinates.
              No distance match is claimed.
            </p>
          )}
        </div>
      )}

      {message && (
        <p className="mt-3 text-sm text-green-700">
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 text-sm text-red-600"
        >
          {error}
        </p>
      )}

      <div className="mt-5">
        <label className="mb-2 block text-sm font-medium text-gray-700">
          Resolution Photo
        </label>

        <input
          type="file"
          accept="image/jpeg,image/png"
          capture="environment"
          onChange={handlePhotoChange}
          disabled={uploading}
          className="block w-full text-sm"
        />

        {photo && (
          <p className="mt-2 text-sm text-gray-600">
            Selected: {photo.name}
          </p>
        )}

        <p className="mt-2 text-xs text-gray-500">
          GPS details, address, date, time and accuracy
          will be visibly added to the photo.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleUpload}
          disabled={
            uploading ||
            loadingGPS ||
            !gps ||
            !photo ||
            (
              complaintGPS &&
              !isWithinVerificationRadius(distance)
            )
          }
          className="rounded-lg bg-green-600 px-4 py-2 text-white disabled:opacity-50"
        >
          {uploading
            ? 'Uploading proof...'
            : 'Upload Proof & Mark Resolved'}
        </button>

        <button
          type="button"
          onClick={onCancel}
          disabled={uploading}
          className="rounded-lg border border-gray-300 px-4 py-2 text-gray-700 disabled:opacity-50"
        >
          Cancel
        </button>
      </div>
    </section>
  )
}
