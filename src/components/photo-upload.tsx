import { useRef } from 'react'
import { ImagePlusIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface PhotoUploadProps {
  /** Name of the photo already uploaded, if any. */
  photoName?: string
  /** Called with the photo the user picked to use as the background. */
  onUpload: (file: File) => void
  /** Shown under the button when the last photo couldn't be used. */
  error?: string | null
}

/** A full-width button for using your own photo as the card background. */
export function PhotoUpload({ photoName, onUpload, error }: PhotoUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <Button
        variant="outline"
        className="w-full min-w-0"
        onClick={() => inputRef.current?.click()}
      >
        <ImagePlusIcon data-icon="inline-start" />
        <span className="truncate">
          {photoName ? `Change photo (${photoName})` : 'Use your own photo'}
        </span>
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Clear it, so picking the same file again still fires onChange.
          event.target.value = ''
          if (file) onUpload(file)
        }}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
