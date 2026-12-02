import React from 'react'
import { formatDate } from '../lib/dates'
import { storefrontLabel } from '../lib/storefronts'
import { Modal } from './ui'

function choiceLabel(value) {
  return value && value.charAt(0).toUpperCase() + value.slice(1).replaceAll('-', ' ')
}

export default function CopyDetails({ copy, gameTitle, platform, onClose }) {
  const fields = [
    ['Platform', platform],
    ['Format', choiceLabel(copy.format)],
    ['Edition', copy.edition || 'Standard edition'],
    ['Store / storefront', storefrontLabel(copy)],
    ['Region', copy.region],
    ['Packaging', choiceLabel(copy.packaging)],
    ['Condition', choiceLabel(copy.condition)],
    ['Ownership state', choiceLabel(copy.state)],
    ['Acquired on', formatDate(copy.acquiredOn)],
    ['Purchase price', copy.price],
    ['Currency', copy.currency],
    ['Storage location', copy.location],
    ['Lent to', copy.lentTo],
  ]
  return <Modal title="Copy details" subtitle={gameTitle} onClose={onClose} dismissOnBackdrop>
    <dl className="copy-details">
      {fields.map(([label, value]) => <div key={label}>
        <dt>{label}</dt>
        <dd>{value === '' || value == null ? '—' : value}</dd>
      </div>)}
      <div className="copy-details-notes">
        <dt>Personal notes</dt>
        <dd className="preserve-lines">{copy.notes || '—'}</dd>
      </div>
    </dl>
  </Modal>
}
