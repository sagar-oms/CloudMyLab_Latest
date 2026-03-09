r"""#ps1_sysnative
        Write-Host "Running Cloudbase-Init setup..."
        Set-ExecutionPolicy -ExecutionPolicy Unrestricted -Scope LocalMachine
        New-Item -Path C:\setup.txt -ItemType File -Force
        Add-Content -Path C:\setup.txt -Value "Setup completed at $(Get-Date)"
        """