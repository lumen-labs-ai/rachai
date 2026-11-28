// Formatos definidos em docs/api.md. Os nomes dos campos são os da API.
export interface Group {
  id: string
  name: string
  created_at: string
}

export interface Participant {
  id: string
  group_id: string
  name: string
  created_at: string
}

export interface FieldError {
  field: string
  code: string
  message: string
}

export interface ErrorBody {
  error: {
    code: string
    message: string
    fields: FieldError[]
  }
}
