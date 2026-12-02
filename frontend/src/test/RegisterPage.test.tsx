import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RegisterPage } from '../features/auth/RegisterPage'

vi.mock('@tanstack/react-router', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-router')>('@tanstack/react-router')
  return {
    ...actual,
    Link: ({ children }: { children: React.ReactNode }) => <a href="/login">{children}</a>,
  }
})

function renderRegister() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <RegisterPage />
    </QueryClientProvider>,
  )
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('RegisterPage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })

  it('registers a business, reserves its selected subdomain and verifies the owner email', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({
        version: '1.0.0',
        categories: [
          {
            stable_key: 'retail-grocery',
            slug: 'retail-grocery',
            parent_slug: null,
            name: 'Retail and grocery',
            description: 'Retail',
            icon: null,
            suggested_capabilities: [],
            required_onboarding_questions: [],
            configuration_pack_refs: [],
            suggested_catalogue_attributes: [],
            risk_classification: 'low',
          },
          {
            stable_key: 'retail-grocery-supermarkets-and-hypermarkets',
            slug: 'retail-grocery-supermarkets-and-hypermarkets',
            parent_slug: 'retail-grocery',
            name: 'Supermarkets and hypermarkets',
            description: 'Large-format grocery retail',
            icon: null,
            suggested_capabilities: [],
            required_onboarding_questions: [],
            configuration_pack_refs: [],
            suggested_catalogue_attributes: [],
            risk_classification: 'low',
          },
          {
            stable_key: 'restaurants-food-service',
            slug: 'restaurants-food-service',
            parent_slug: null,
            name: 'Restaurants and food service',
            description: 'Food-service businesses',
            icon: null,
            suggested_capabilities: [],
            required_onboarding_questions: [],
            configuration_pack_refs: [],
            suggested_catalogue_attributes: [],
            risk_classification: 'low',
          },
          {
            stable_key: 'restaurants-food-service-cafes',
            slug: 'restaurants-food-service-cafes',
            parent_slug: 'restaurants-food-service',
            name: 'Cafes',
            description: 'Cafe businesses',
            icon: null,
            suggested_capabilities: [],
            required_onboarding_questions: [],
            configuration_pack_refs: [],
            suggested_catalogue_attributes: [],
            risk_classification: 'low',
          },
        ],
      }))
      .mockResolvedValueOnce(jsonResponse({
        suggestions: [{ slug: 'greenvalley', subdomain: 'greenvalley.communitygroup.co.ke', available: true }],
        base_domain: 'communitygroup.co.ke',
      }))
      .mockResolvedValueOnce(jsonResponse({
        attempt_uuid: '01J9Z000000000000000000000',
        slug: 'greenvalley',
        expires_at: '2099-01-01T00:00:00Z',
      }, 201))
      .mockResolvedValueOnce(jsonResponse({ completed: true, tenant_uuid: '01J9Z000000000000000000001' }))

    renderRegister()
    await userEvent.type(screen.getByLabelText('Business name'), 'Green Valley Supermarket')
    const categorySelect = await screen.findByLabelText('Business category')
    const subcategorySelect = screen.getByLabelText('Business subcategory')
    expect(subcategorySelect).toBeDisabled()
    await userEvent.selectOptions(categorySelect, 'retail-grocery')
    expect(subcategorySelect).toBeEnabled()
    expect(screen.getByRole('option', { name: 'Supermarkets and hypermarkets' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Cafes' })).not.toBeInTheDocument()
    await userEvent.selectOptions(categorySelect, 'restaurants-food-service')
    expect(subcategorySelect).not.toHaveDisplayValue('Supermarkets and hypermarkets')
    expect(screen.getByRole('option', { name: 'Cafes' })).toBeInTheDocument()
    await userEvent.selectOptions(categorySelect, 'retail-grocery')
    await userEvent.selectOptions(subcategorySelect, 'retail-grocery-supermarkets-and-hypermarkets')
    await userEvent.selectOptions(screen.getByLabelText('Initial modules'), 'both')
    await userEvent.type(screen.getByLabelText('Owner’s full name'), 'Jane Mwangi')
    await userEvent.type(screen.getByLabelText('Owner’s email'), 'jane@example.com')
    expect(screen.getByLabelText('Operating mode')).toHaveDisplayValue('Manual / spreadsheets')
    expect(screen.queryByText(/Choose Manual \/ spreadsheets/)).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'External POS or ERP' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'BrathaMatu POS' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Operating mode'), 'external')
    await userEvent.type(screen.getByLabelText('Password'), 'ValidPass1!')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'ValidPass1!')
    await userEvent.click(screen.getByRole('button', { name: /continue to business link/i }))

    await screen.findAllByText('greenvalley.communitygroup.co.ke')
    expect(screen.getByText(/Custom business domains are not supported/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /greenvalley\.communitygroup\.co\.ke/i }))
    await userEvent.click(screen.getByRole('checkbox', { name: /i accept this generated workspace address/i }))
    await userEvent.click(screen.getByRole('button', { name: /reserve generated address and send verification code/i }))

    expect(await screen.findByRole('heading', { name: 'Verify your email' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Verification code'), '123456')
    await userEvent.click(screen.getByRole('button', { name: /verify and create workspace/i }))

    expect(await screen.findByRole('heading', { name: 'Your workspace is ready' })).toBeInTheDocument()
    expect(screen.getByText('https://greenvalley.communitygroup.co.ke')).toBeInTheDocument()
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4))

    const [, registrationRequest] = fetchMock.mock.calls[2]
    expect(JSON.parse(String(registrationRequest?.body))).toMatchObject({
      business_name: 'Green Valley Supermarket',
      owner_email: 'jane@example.com',
      operating_mode: 'external',
      module_selection: 'both',
      industry: 'Supermarkets and hypermarkets',
      activity_category_slugs: ['retail-grocery-supermarkets-and-hypermarkets'],
      slug: 'greenvalley',
      domain_accepted: true,
    })
    expect(registrationRequest?.headers).toMatchObject({ 'Idempotency-Key': expect.any(String) })
  }, 15_000)
})
