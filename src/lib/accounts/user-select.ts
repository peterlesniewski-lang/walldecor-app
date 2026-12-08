export const userSelect = {
  id: true,
  username: true,
  email: true,
  name: true,
  role: true,
  isActive: true,
  mustChangePassword: true,
  passwordChangedAt: true,
  employeeId: true,
  salonAccess: true,
  createdAt: true,
  employee: {
    select: {
      firstName: true,
      lastName: true,
      position: true,
      divisionId: true,
      costCenterId: true,
      active: true,
    },
  },
} as const
