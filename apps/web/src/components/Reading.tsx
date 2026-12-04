import { lazy, Suspense } from 'react'
import { closeReader, reading } from '../lib/reading'
import { useStore } from '../lib/store'
import { Boundary } from './Boundary'

// Where reading mode shows, over everything. The reader and its fonts load
// only the first time a notebook is read.
const Reader = lazy(() => import('./Reader'))

export function ReaderHost() {
  const id = useStore(reading)
  if (!id) return null
  return (
    <Boundary what="reading mode">
      <Suspense fallback={<div className="reader" data-colors="paper" />}>
        <Reader key={id} id={id} onClose={closeReader} />
      </Suspense>
    </Boundary>
  )
}
