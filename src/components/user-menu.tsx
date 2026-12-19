import {
  Avatar,
  type MantineColorScheme,
  Menu,
  SegmentedControl,
  Text,
  UnstyledButton,
  useMantineColorScheme,
} from "@mantine/core";
import { Link, useRouteContext, useRouter } from "@tanstack/react-router";
import { FileDown, LogOut, ShieldCheck } from "lucide-react";
import { authClient } from "#/lib/auth-client";

/** Avatar in the header → who's signed in, light/dark, report export, account, Log out. */
export function UserMenu() {
  const router = useRouter();
  // From the _authed layout's beforeLoad (getViewer).
  const { user } = useRouteContext({ from: "/_authed" });
  // Saved in localStorage by Mantine; "auto" follows the device setting.
  const { colorScheme, setColorScheme } = useMantineColorScheme();

  async function logOut() {
    await authClient.signOut(); // clears the session cookie
    await router.navigate({ to: "/login", replace: true });
    // Drop cached loader data from the signed-in pages.
    await router.invalidate();
  }

  return (
    <Menu position="bottom-end" width={220} withArrow>
      <Menu.Target>
        <UnstyledButton aria-label="Account">
          <Avatar name={user.name} color="initials" size="md" />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>
          <Text size="sm" fw={500} c="var(--mantine-color-text)" truncate>
            {user.name}
          </Text>
          <Text size="xs" truncate>
            {user.email}
          </Text>
        </Menu.Label>
        <Menu.Divider />
        <Menu.Label>Appearance</Menu.Label>
        <SegmentedControl
          fullWidth
          size="xs"
          mx={6}
          mb={6}
          value={colorScheme}
          onChange={(v) => setColorScheme(v as MantineColorScheme)}
          data={[
            { label: "Light", value: "light" },
            { label: "System", value: "auto" },
            { label: "Dark", value: "dark" },
          ]}
        />
        <Menu.Divider />
        <Menu.Item
          component={Link}
          to="/report"
          leftSection={<FileDown size={16} />}
        >
          Export a report
        </Menu.Item>
        <Menu.Item
          component={Link}
          to="/account"
          leftSection={<ShieldCheck size={16} />}
        >
          Account and security
        </Menu.Item>
        <Menu.Item leftSection={<LogOut size={16} />} onClick={logOut}>
          Log out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
